// SQS -> Step Functions: start one Express workflow per vote.
// The workflow drops duplicate devices, increments the count and emits an event.
const { SFNClient, StartExecutionCommand } = require('@aws-sdk/client-sfn');

const sfn = new SFNClient({});
const VOTER_TTL_SECONDS = 30 * 24 * 60 * 60;   // a device can vote again after 30 days

exports.handler = async (event) => {
  const batchItemFailures = [];
  const ttl = Math.floor(Date.now() / 1000) + VOTER_TTL_SECONDS;

  for (const record of event.Records) {
    let vote;
    try {
      vote = JSON.parse(record.body);
    } catch {
      // A message that is not JSON can never succeed: log it and drop it
      console.error('Dropping malformed message', record.messageId);
      continue;
    }

    try {
      await sfn.send(new StartExecutionCommand({
        stateMachineArn: process.env.STATE_MACHINE_ARN,
        input: JSON.stringify({ os: vote.os, deviceId: vote.deviceId, ttl }),
      }));
    } catch (err) {
      // Only this message goes back to the queue (partial batch response)
      console.error('Failed to start the workflow for', record.messageId, err);
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
};
