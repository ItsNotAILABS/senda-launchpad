import concurrent.futures,pathlib,sqlite3,tempfile,threading,unittest
from fixture_harness import *
class Faults(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.d=pathlib.Path(self.tmp.name)
        self.w=Witness(self.d/"independent.sqlite");self.local=self.d/"local.sqlite"
        self.c=ClientStore(self.local,self.w,init=True)
    def tearDown(self):self.tmp.cleanup()
    def provider(self,mode):
        p=Provider(self.w,mode);self.addCleanup(p.close);return p
    def retry_both(self,p):
        restarted=ClientStore(self.local,self.w)
        self.assertEqual(restarted.confirm("first",100,p.dispatch),"pending_or_resolved_no_dispatch")
        self.assertEqual(restarted.confirm("second",100,p.dispatch),"pending_or_resolved_no_dispatch")
    def test_normal(self):
        p=self.provider("normal");self.assertEqual(self.c.confirm("first",100,p.dispatch),"fixture_confirmed")
        self.retry_both(p);self.assertEqual(self.w.counts(),(1,1))
    def test_lost_before_provider(self):
        p=self.provider("lost_before_provider");self.assertEqual(self.c.confirm("first",100,p.dispatch),"pending")
        self.retry_both(p);self.assertEqual(self.w.counts(),(0,0))
    def test_lost_before_effect(self):
        p=self.provider("lost_before_effect");self.assertEqual(self.c.confirm("first",100,p.dispatch),"pending")
        self.retry_both(p);self.assertEqual(self.w.counts(),(1,0))
    def test_lost_after_effect(self):
        p=self.provider("lost_after_effect");self.assertEqual(self.c.confirm("first",100,p.dispatch),"pending")
        self.retry_both(p);self.assertEqual(self.w.counts(),(1,1))
    def test_stop_after_witness(self):
        p=self.provider("normal");self.assertEqual(self.c.confirm("first",100,p.dispatch,fail_at="after_witness_grant"),"pending")
        self.retry_both(p);self.assertEqual(self.w.counts(),(0,0))
    def test_stop_before_witness(self):
        p=self.provider("normal");self.assertEqual(self.c.confirm("first",100,p.dispatch,fail_at="after_local_claim"),"pending")
        self.assertEqual(ClientStore(self.local,self.w).confirm("second",100,p.dispatch),"quarantined")
        self.assertEqual(self.w.counts(),(0,0))
    def race(self,ids):
        p=self.provider("lost_after_effect");gate=threading.Barrier(2)
        def click(i):
            c=ClientStore(self.local,self.w);gate.wait()
            return c.confirm(i,100,p.dispatch)
        with concurrent.futures.ThreadPoolExecutor(2) as e:r=list(e.map(click,ids))
        self.assertEqual(r.count("pending"),1)
        self.assertTrue(any(x in ("quarantined","pending_or_resolved_no_dispatch") for x in r))
        self.assertEqual(self.w.counts(),(1,1))
    def test_race_same_intent(self):self.race(["first","first"])
    def test_race_different_intents(self):self.race(["first","second"])
    def test_old_db_restore_quarantines(self):
        old=self.d/"old.sqlite"
        with sqlite3.connect(self.local) as src,sqlite3.connect(old) as dst:src.backup(dst)
        p=self.provider("lost_after_effect");self.assertEqual(self.c.confirm("first",100,p.dispatch),"pending")
        restored=ClientStore(old,self.w);self.assertEqual(restored.confirm("other",100,p.dispatch),"quarantined")
        self.assertEqual(self.w.counts(),(1,1))
    def test_witness_write_failure_stays_pending(self):
        from unittest.mock import patch
        p=self.provider("normal")
        with patch.object(self.w,"reserve",side_effect=sqlite3.OperationalError("fixture write failed")):
            with self.assertRaises(sqlite3.OperationalError):self.c.confirm("first",100,p.dispatch)
        self.assertEqual(self.c.state()[3],"pending")
        self.assertEqual(ClientStore(self.local,self.w).confirm("other",100,p.dispatch),"quarantined")
        self.assertEqual(self.w.counts(),(0,0))
    def test_missing_db_never_created(self):
        path=self.d/"missing.sqlite"
        with self.assertRaises(RuntimeError):ClientStore(path,self.w)
        self.assertFalse(path.exists())

# Cross-process fixture checks use actual independent SQLite connections and
# loopback provider. Never import or invoke the real adapter.
def process_click(local,witness_path,port,intent,barrier, queue, kill_mode=None):
    import os,http.client,json
    w=Witness(witness_path);c=ClientStore(local,w)
    def send(req):
        if kill_mode=="after_grant":os._exit(77)
        h=http.client.HTTPConnection("127.0.0.1",port,timeout=3)
        try:
            h.request("POST","/fixture/subscribe",json.dumps(req),{"Content-Type":"application/json"})
            r=h.getresponse();result=json.loads(r.read())
        finally:h.close()
        if kill_mode=="after_effect_before_local_ack":os._exit(78)
        return result
    if barrier:barrier.wait(timeout=5)
    queue.put(c.confirm(intent,100,send))

class ProcessFaults(unittest.TestCase):
    def setUp(self):
        import multiprocessing
        self.ctx=multiprocessing.get_context("spawn")
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.d=pathlib.Path(self.tmp.name)
        self.w=Witness(self.d/"witness.sqlite");self.local=self.d/"client.sqlite"
        ClientStore(self.local,self.w,init=True)
        self.provider=Provider(self.w,"normal");self.addCleanup(self.provider.close)
    def tearDown(self):pass
    def race(self,ids):
        gate=self.ctx.Barrier(2);q=self.ctx.Queue()
        ps=[self.ctx.Process(target=process_click,args=(self.local,self.w.path,self.provider.server.server_address[1],i,gate,q)) for i in ids]
        for p in ps:p.start()
        for p in ps:p.join(10);self.assertEqual(p.exitcode,0)
        states=[q.get(timeout=2),q.get(timeout=2)]
        self.assertEqual(states.count("fixture_confirmed"),1)
        self.assertEqual(self.w.counts(),(1,1))
    def test_separate_process_same_intent(self):self.race(["a","a"])
    def test_separate_process_distinct_intents(self):self.race(["a","b"])
    def crash(self,mode,exitcode,counts):
        q=self.ctx.Queue()
        p=self.ctx.Process(target=process_click,args=(self.local,self.w.path,self.provider.server.server_address[1],"click-one",None,q,mode))
        p.start();p.join(10);self.assertEqual(p.exitcode,exitcode)
        self.assertEqual(self.w.counts(),counts)
        c=ClientStore(self.local,self.w)
        self.assertEqual(c.state()[3],"pending")
        self.assertEqual(c.confirm("new-click",100,self.provider.dispatch),"pending_or_resolved_no_dispatch")
        self.assertEqual(self.w.counts(),counts)
    def test_process_death_after_grant(self):self.crash("after_grant",77,(0,0))
    def test_process_death_after_effect_before_local_ack(self):self.crash("after_effect_before_local_ack",78,(1,1))

if __name__=="__main__":unittest.main(verbosity=2)
