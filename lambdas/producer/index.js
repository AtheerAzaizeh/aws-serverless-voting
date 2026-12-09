// POST /vote: validate the vote and put it on the SQS queue. Returns 202 at once;
// the queue absorbs traffic spikes and the processor handles votes in batches.
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');

const sqs = new SQSClient({});
const OPTIONS = ['Linux', 'Windows', 'Mac'];

const reply = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// Returns { os, deviceId } for a valid body, otherwise null
function parseVote(body) {
  let vote;
  try {
    vote = JSON.parse(body || '{}');
  } catch {
    return null;
  }
  if (!vote || !OPTIONS.includes(vote.os)) return null;
  if (typeof vote.deviceId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(vote.deviceId)) return null;
  return { os: vote.os, deviceId: vote.deviceId };
}

exports.handler = async (event) => {
  const body = event.isBase64Encoded
    ? Buffer.from(event.body || '', 'base64').toString('utf8')
    : event.body;

  const vote = parseVote(body);
  if (!vote) {
    return reply(400, { message: 'Expected {"os": "Linux" | "Windows" | "Mac", "deviceId": "<id>"}' });
  }

  await sqs.send(new SendMessageCommand({
    QueueUrl: process.env.QUEUE_URL,
    MessageBody: JSON.stringify(vote),
  }));
  return reply(202, { message: 'Accepted' });
};

exports.parseVote = parseVote;
