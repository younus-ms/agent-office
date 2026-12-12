Runtime data folder.

Created automatically on first start. It holds:
  office.json        all state (users, agents, tasks, providers, token ledger)
  .data-key          the AES key for provider keys (or set OFFICE_DATA_KEY instead)
  logs/              audit-YYYY-MM-DD.jsonl
  agents/<id>/       inbox, outbox and memory.md for each agent
  initial-admin.txt  the generated first admin password (delete after you change it)

Back this folder up. Do not put it in git.
