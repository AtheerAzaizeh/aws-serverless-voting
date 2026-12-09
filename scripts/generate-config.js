// Write frontend/.env.local from the stack outputs saved by `cdk deploy --outputs-file outputs.json`.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outputs = JSON.parse(fs.readFileSync(path.join(root, 'outputs.json'), 'utf8')).VotingStack;
if (!outputs || !outputs.VoteApiUrl || !outputs.WebSocketUrl) {
  console.error('outputs.json is missing VotingStack.VoteApiUrl or VotingStack.WebSocketUrl');
  process.exit(1);
}

const env = `VITE_API_URL=${outputs.VoteApiUrl}\nVITE_WS_URL=${outputs.WebSocketUrl}\n`;
fs.writeFileSync(path.join(root, 'frontend', '.env.local'), env);
console.log('Wrote frontend/.env.local');
