Constructs for the AWS ECS patterns

# API Gateway Load Balanced Fargate Service CDK Construct

## Overview

The `ApiGatewayLoadBalancedFargateService` construct provisions an HTTP API (API Gateway v2),
a VPC Link, a Cloud Map private DNS namespace, and an ECS Fargate service wired together in a single L3 pattern.

## Usage

```ts
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as servicediscovery from 'aws-cdk-lib/aws-servicediscovery';
import { ApiGatewayLoadBalancedFargateService } from '@open-constructs/aws-cdk/aws-ecs-patterns';

const app = new cdk.App();
const stack = new cdk.Stack(app, 'ApiGatewayFargateStack');

const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
const cluster = new ecs.Cluster(stack, 'Cluster', { vpc });

const taskDefinition = new ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
  cpu: 256,
  memoryLimitMiB: 512,
});
const container = taskDefinition.addContainer('AppContainer', {
  image: ecs.ContainerImage.fromRegistry('nginx'),
});
container.addPortMappings({ containerPort: 80 });

const service = new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
  vpc,
  cluster,
  taskDefinition,
});

new cdk.CfnOutput(stack, 'ApiEndpoint', {
  value: service.api.apiEndpoint,
});
```

## Low-cost Example (Public Subnets)

To minimize cost, place tasks in public subnets and assign public IPs (no NAT):

```ts
const vpc = new ec2.Vpc(stack, 'Vpc', {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: 'Public', subnetType: ec2.SubnetType.PUBLIC }],
});

new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
  vpc,
  cluster,
  taskDefinition,
  assignPublicIp: true,
  vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
  vpcLinkSubnets: { subnetType: ec2.SubnetType.PUBLIC },
});
```

## Customization Examples

### Target a specific container and port

```ts
new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
  vpc,
  cluster,
  taskDefinition,
  containerName: 'AppContainer',
  containerPort: 8080,
});
```

## Notes

- This construct creates an HTTP API with a default route pointing to the service discovery integration.
- Cloud Map registrations require a single TCP port mapping (port ranges are not supported).
- `cloudMapFailureThreshold` must be an integer between 1 and 10.
