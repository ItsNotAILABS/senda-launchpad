"""Private local fault-injection contract. Not the original Launchpad wrapper.
No real account, credential, Arena URL, or external network route."""
import hashlib, http.client, json, pathlib, sqlite3, threading, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ACCOUNT="fixture-paper-account"
FUND="fixture-fund"
def connect(path):
    return sqlite3.connect(path,timeout=5,isolation_level=None)
def digest(intent,amount):
    return hashlib.sha256(json.dumps([ACCOUNT,FUND,intent,amount],separators=(",",":")).encode()).hexdigest()

class Witness:
    """Independent durable grant/effect witness in separate SQLite DB; fixture only.
    A grant is never re-issued after a crash. No cross-DB atomicity claimed."""
    def __init__(self,path):
        self.path=path
        with connect(path) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("CREATE TABLE IF NOT EXISTS grant_log (account TEXT PRIMARY KEY, generation INTEGER NOT NULL, intent TEXT NOT NULL, binding TEXT NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS provider_requests (n INTEGER PRIMARY KEY, body TEXT NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS provider_effects (n INTEGER PRIMARY KEY, body TEXT NOT NULL)")
    def highwater(self):
        with connect(self.path) as db:
            row=db.execute("SELECT generation,intent,binding FROM grant_log WHERE account=?",(ACCOUNT,)).fetchone()
            return row or (0,None,None)
    def reserve(self,generation,intent,binding):
        with connect(self.path) as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                if db.execute("SELECT 1 FROM grant_log WHERE account=?",(ACCOUNT,)).fetchone():
                    db.execute("ROLLBACK");return False
                db.execute("INSERT INTO grant_log VALUES(?,?,?,?)",(ACCOUNT,generation,intent,binding))
                db.execute("COMMIT");return True
            except BaseException:db.execute("ROLLBACK");raise
    def counts(self):
        with connect(self.path) as db:
            return tuple(db.execute("SELECT count(*) FROM "+x).fetchone()[0] for x in ("provider_requests","provider_effects"))
    def provider(self,req,commit):
        with connect(self.path) as db:
            db.execute("BEGIN IMMEDIATE")
            raw=json.dumps(req,sort_keys=True)
            db.execute("INSERT INTO provider_requests(body) VALUES(?)",(raw,))
            if commit:db.execute("INSERT INTO provider_effects(body) VALUES(?)",(raw,))
            db.execute("COMMIT")

class ClientStore:
    """Reference contract: local account claim then independent witness before send.
    Any mismatch/quarantine remains read-only. Never clear ambiguous pending state."""
    def __init__(self,path,witness,init=False):
        self.path=path;self.witness=witness
        if init:
            with connect(path) as db:
                db.execute("PRAGMA journal_mode=WAL")
                db.execute("CREATE TABLE IF NOT EXISTS claim (account TEXT PRIMARY KEY,generation INTEGER NOT NULL,intent TEXT NOT NULL,binding TEXT NOT NULL,state TEXT NOT NULL)")
        elif not pathlib.Path(path).is_file():raise RuntimeError("missing local database")
    def state(self):
        with connect(self.path) as db:
            return db.execute("SELECT generation,intent,binding,state FROM claim WHERE account=?",(ACCOUNT,)).fetchone()
    def confirm(self,intent,amount,dispatch,fail_at=None):
        # No external path. A UI click supplies a validated opaque intent and bounded positive amount.
        if not isinstance(intent,str) or not intent or type(amount) is not int or not 0<amount<=5000000:raise ValueError("invalid fixture intent")
        b=digest(intent,amount)
        # SQL writer arbitration between independent client stores/processes.
        with connect(self.path) as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                local=db.execute("SELECT generation,intent,binding,state FROM claim WHERE account=?",(ACCOUNT,)).fetchone()
                remote=self.witness.highwater()
                if (local and local[:3]!=remote) or (not local and remote[0]!=0):
                    db.execute("ROLLBACK");return "quarantined"
                if local:db.execute("ROLLBACK");return "pending_or_resolved_no_dispatch"
                db.execute("INSERT INTO claim VALUES(?,?,?,?,?)",(ACCOUNT,1,intent,b,"pending"))
                db.execute("COMMIT")
            except BaseException:db.execute("ROLLBACK");raise
        if fail_at=="after_local_claim":return "pending"
        # Independent high-water grant must precede any possible request. If either
        # store cannot be written/read, caller remains pending/quarantined.
        if not self.witness.reserve(1,intent,b):return "quarantined"
        if fail_at=="after_witness_grant":return "pending"
        try:receipt=dispatch({"account":ACCOUNT,"fund":FUND,"intent":intent,"amount":amount,"binding":b})
        except Exception:return "pending"
        # In this synthetic provider only, an exact fixture receipt is authoritative.
        if receipt!={"fixture_committed":True,"binding":b}:return "pending"
        with connect(self.path) as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("UPDATE claim SET state='fixture_confirmed' WHERE account=? AND generation=1 AND intent=? AND binding=? AND state='pending'",(ACCOUNT,intent,b))
            db.execute("COMMIT")
        return "fixture_confirmed"

class Provider:
    """Actual loopback HTTP provider; no deduplication by design.
    Every accepted POST is separately counted. Faults return no response."""
    def __init__(self,witness,mode):
        self.witness=witness;self.mode=mode
        w=witness;m=mode
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*_):pass
            def do_POST(self):
                if self.path!="/fixture/subscribe":self.send_error(404);return
                req=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if m=="lost_before_effect":
                    w.provider(req,False);self.close_connection=True;return
                w.provider(req,True)
                if m=="lost_after_effect":
                    self.close_connection=True;return
                reply=json.dumps({"fixture_committed":True,"binding":req["binding"]}).encode()
                self.send_response(200);self.send_header("Content-Length",str(len(reply)));self.end_headers();self.wfile.write(reply)
        self.server=ThreadingHTTPServer(("127.0.0.1",0),Handler)
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
    def dispatch(self,req):
        if self.mode=="lost_before_provider":raise TimeoutError("fixture transport never reached provider")
        c=http.client.HTTPConnection("127.0.0.1",self.server.server_address[1],timeout=3)
        try:
            c.request("POST","/fixture/subscribe",json.dumps(req),{"Content-Type":"application/json"})
            res=c.getresponse()
            if res.status!=200:raise RuntimeError("fixture rejected")
            return json.loads(res.read())
        finally:c.close()
    def close(self):self.server.shutdown();self.server.server_close();self.thread.join()
