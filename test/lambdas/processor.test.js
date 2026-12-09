const { mockClient } = require('aws-sdk-client-mock');
const { SFNClient, StartExecutionCommand } = require('@aws-sdk/client-sfn');

const sfnMock = mockClient(SFNClient);
process.env.STATE_MACHINE_ARN = 'arn:aws:states:us-east-1:123456789012:stateMachine:VoteLogic';
const { handler } = require('../../lambdas/processor/index.js');

const record = (messageId, vote) => ({ messageId, body: JSON.stringify(vote) });

beforeEach(() => sfnMock.reset());

test('starts one workflow per vote, with a 30-day TTL', async () => {
  sfnMock.on(StartExecutionCommand).resolves({});
  const before = Math.floor(Date.now() / 1000);

  const res = await handler({
    Records: [
      record('1', { os: 'Linux', deviceId: 'device-1' }),
      record('2', { os: 'Mac', deviceId: 'device-2' }),
    ],
  });

  expect(res.batchItemFailures).toEqual([]);
  const calls = sfnMock.commandCalls(StartExecutionCommand);
  expect(calls.map((c) => c.args[0].input.stateMachineArn)).toEqual([
    process.env.STATE_MACHINE_ARN,
    process.env.STATE_MACHINE_ARN,
  ]);
  const inputs = calls.map((c) => JSON.parse(c.args[0].input.input));
  expect(inputs.map(({ os, deviceId }) => ({ os, deviceId }))).toEqual([
    { os: 'Linux', deviceId: 'device-1' },
    { os: 'Mac', deviceId: 'device-2' },
  ]);
  expect(inputs[0].ttl).toBeGreaterThanOrEqual(before + 30 * 24 * 60 * 60);
});

test('returns only the messages that failed, so SQS retries just those', async () => {
  sfnMock.on(StartExecutionCommand).rejectsOnce(new Error('Throttled')).resolves({});

  const res = await handler({
    Records: [
      record('a', { os: 'Linux', deviceId: 'device-1' }),
      record('b', { os: 'Windows', deviceId: 'device-2' }),
    ],
  });

  expect(res.batchItemFailures).toEqual([{ itemIdentifier: 'a' }]);
  expect(sfnMock.commandCalls(StartExecutionCommand)).toHaveLength(2);
});

test('drops a message that is not JSON instead of retrying it forever', async () => {
  const res = await handler({ Records: [{ messageId: 'x', body: 'not json' }] });
  expect(res.batchItemFailures).toEqual([]);
  expect(sfnMock.commandCalls(StartExecutionCommand)).toHaveLength(0);
});
