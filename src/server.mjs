import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { DraftError, draftLaunch } from "./draft.mjs";
import { readMint, reconcile } from "./receipt.mjs";

const page = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Senda Launchpad beta v1</title>
  <style>
    body { font-family: Georgia, serif; margin: 2rem auto; max-width: 40rem; color: #14221c; background: #f4f7f4; }
    code, input, button { font-family: ui-monospace, monospace; }
    label { display: block; margin-top: 0.8rem; font-size: 0.9rem; }
    input { width: 100%; box-sizing: border-box; padding: 0.5rem; }
    button { margin-top: 1rem; padding: 0.6rem 1rem; }
    pre { white-space: pre-wrap; background: #fff; padding: 1rem; }
  </style>
</head>
<body>
  <p>Beta v1 · Solana mainnet · the wallet signs</p>
  <h1>Senda Launchpad</h1>
  <p>This desk drafts mint terms. It does not hold a key, sign, or report a mint as complete.</p>
  <form id="draft">
    <label>Name <input name="name" required maxlength="32" /></label>
    <label>Symbol <input name="symbol" required maxlength="10" /></label>
    <label>Decimals <input name="decimals" type="number" min="0" max="9" value="6" required /></label>
    <label>Supply <input name="supply" type="number" min="1" value="1000000" required /></label>
    <label>Owner public key <input name="payer" required /></label>
    <button type="submit">Draft terms</button>
  </form>
  <pre id="out"></pre>
  <script>
    document.getElementById("draft").onsubmit = async (event) => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.target));
      body.decimals = Number(body.decimals);
      body.supply = Number(body.supply);
      body.cluster = "mainnet-beta";
      const response = await fetch("/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      document.getElementById("out").textContent = JSON.stringify(await response.json(), null, 2);
    };
  </script>
</body>
</html>`;

export function createApp() {
  return createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "senda-launchpad", beta: "v1", cluster: "mainnet-beta" }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(page);
      return;
    }
    if (req.method === "POST" && url.pathname === "/receipt") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "body must be JSON" }));
        return;
      }
      try {
        const draft = draftLaunch(body);
        const account = await readMint(body.mint, body.signature);
        const result = reconcile(draft, account);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, ...result }));
      } catch (error) {
        const message = error instanceof DraftError ? error.message : "the mint is not finalized";
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, status: "pending", receipt: null, reason: message }));
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/draft") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "body must be JSON" }));
        return;
      }
      try {
        const draft = draftLaunch(body);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, draft }));
      } catch (error) {
        const message = error instanceof DraftError ? error.message : "draft failed";
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: message }));
      }
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "not found" }));
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT || 8090);
  createApp().listen(port, "127.0.0.1", () => {
    console.log(`senda-launchpad beta v1 at http://127.0.0.1:${port}`);
  });
}
