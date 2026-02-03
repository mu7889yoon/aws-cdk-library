import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ocf from '../../src';

class ApiGatewayLoadBalancedFargateServiceStack extends cdk.Stack {
  constructor(scope: Construct) {
    super(scope, 'ApiGatewayLoadBalancedFargateServiceStack');

    const vpc = new cdk.aws_ec2.Vpc(this, 'Vpc', {
      maxAzs: 2,
      natGateways: 1,
    });

    const cluster = new cdk.aws_ecs.Cluster(this, 'Cluster', {
      vpc,
    });

    const taskDefinition = new cdk.aws_ecs.FargateTaskDefinition(this, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });

    const container = taskDefinition.addContainer('AppContainer', {
      image: cdk.aws_ecs.ContainerImage.fromRegistry('nginx'),
    });

    container.addPortMappings({ containerPort: 80 });

    new ocf.aws_ecs_patterns.ApiGatewayLoadBalancedFargateService(this, 'Service', {
      vpc,
      cluster,
      taskDefinition,
      desiredCount: 1,
    });
  }
}

const app = new cdk.App();
const testCase = new ApiGatewayLoadBalancedFargateServiceStack(app);
new IntegTest(app, 'ApiGatewayLoadBalancedFargateServiceInteg', {
  testCases: [testCase],
});

app.synth();
