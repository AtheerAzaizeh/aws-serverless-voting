#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { VotingStack } from '../lib/voting-stack.js';

const app = new cdk.App();
new VotingStack(app, 'VotingStack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' },
});
