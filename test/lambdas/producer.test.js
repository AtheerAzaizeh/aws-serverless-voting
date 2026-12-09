const { mockClient } = require('aws-sdk-client-mock');
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');

const sqsMock = mockClient(SQSClient);
process.env.QUEUE_URL = 'https://sqs.us-east-1.amazonaws.com/123456789012/VoteQueue';
const { handler } = require('../../lambdas/producer/index.js');

beforeEach(() => sqsMock.reset());

test('queues a valid vote and answers 202', async () => {
  sqsMock.on(SendMessageCommand).resolves({});
  const res = await handler({ body: JSON.stringify({ os: 'Linux', deviceId: 'abc12345def' }) });

  expect(res.statusCode).toBe(202);
  const calls = sqsMock.commandCalls(SendMessageCommand);
  expect(calls).toHaveLength(1);
  expect(calls[0].args[0].input.QueueUrl).toBe(process.env.QUEUE_URL);
  expect(JSON.parse(calls[0].args[0].input.MessageBody)).toEqual({ os: 'Linux', deviceId: 'abc12345def' });
});

test('reads base64-encoded bodies', async () => {
  sqsMock.on(SendMessageCommand).resolves({});
  const body = Buffer.from(JSON.stringify({ os: 'Mac', deviceId: 'device-1234' })).toString('base64');
  const res = await handler({ body, isBase64Encoded: true });
  expect(res.statusCode).toBe(202);
});

test.each([
  ['a body that is not JSON', '{oops'],
  ['an unknown option', JSON.stringify({ os: 'BeOS', deviceId: 'abc12345def' })],
  ['a missing device id', JSON.stringify({ os: 'Mac' })],
  ['a device id with markup', JSON.stringify({ os: 'Mac', deviceId: '<script>x</script>' })],
  ['an empty body', undefined],
])('rejects %s with 400 and queues nothing', async (_name, body) => {
  const res = await handler({ body });
  expect(res.statusCode).toBe(400);
  expect(sqsMock.commandCalls(SendMessageCommand)).toHaveLength(0);
});
