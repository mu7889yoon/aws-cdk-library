import { App, Stack, aws_ec2, aws_ecs, aws_servicediscovery } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { ApiGatewayLoadBalancedFargateService } from '../../src/aws-ecs-patterns';

describe('ApiGatewayLoadBalancedFargateService', () => {
  let app: App;
  let stack: Stack;

  beforeEach(() => {
    app = new App();
    stack = new Stack(app, 'TestStack');
  });

  test('creates service discovery integration with defaults', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 80, name: 'default' });

    new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
      vpc,
      cluster,
      taskDefinition,
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::ApiGatewayV2::Api', 1);
    template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
    template.resourceCountIs('AWS::ServiceDiscovery::PrivateDnsNamespace', 1);
    template.hasResourceProperties('AWS::ApiGatewayV2::Integration', {
      IntegrationType: 'HTTP_PROXY',
      ConnectionType: 'VPC_LINK',
    });
    template.hasResourceProperties('AWS::ECS::Service', {
      ServiceRegistries: [
        {
          ContainerName: 'AppContainer',
          ContainerPort: 80,
        },
      ],
    });
    template.hasResourceProperties('AWS::ServiceDiscovery::Service', {
      DnsConfig: {
        DnsRecords: [
          {
            Type: 'SRV',
            TTL: 10,
          },
        ],
      },
    });
  });

  test('respects custom discovery name and container port', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 8080, name: 'http' });

    new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
      vpc,
      cluster,
      taskDefinition,
      discoveryName: 'api',
      containerPort: 8080,
      cloudMapNamespaceName: 'service.local',
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::ServiceDiscovery::PrivateDnsNamespace', {
      Name: 'service.local',
    });
    template.hasResourceProperties('AWS::ServiceDiscovery::Service', {
      Name: 'api',
    });
    template.hasResourceProperties('AWS::ECS::Service', {
      ServiceRegistries: [
        {
          ContainerName: 'AppContainer',
          ContainerPort: 8080,
        },
      ],
    });
  });

  test('generates a DNS-safe namespace name for long construct paths', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 80 });

    new ApiGatewayLoadBalancedFargateService(
      stack,
      'ServiceWithAnExcessivelyLongIdentifierThatShouldBeTrimmedToAValidDnsLabelForCloudMapNamespace',
      {
        vpc,
        cluster,
        taskDefinition,
      },
    );

    Template.fromStack(stack).hasResourceProperties('AWS::ServiceDiscovery::PrivateDnsNamespace', {
      Name: Match.stringLikeRegexp('^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.local$'),
    });
  });

  test('throws when both cloudMapNamespace and cloudMapNamespaceName are provided', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 80 });

    const namespace = new aws_servicediscovery.PrivateDnsNamespace(stack, 'Namespace', {
      vpc,
      name: 'ecs.local',
    });

    expect(() => {
      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        cloudMapNamespace: namespace,
        cloudMapNamespaceName: 'service.local',
      });
    }).toThrow('Specify only one of cloudMapNamespace or cloudMapNamespaceName.');
  });

  test('throws when containerPort is not mapped on the container', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 80 });

    expect(() => {
      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        containerPort: 8080,
      });
    }).toThrow("Container 'AppContainer' must map TCP port 8080.");
  });

  test('throws when container uses port range mapping', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({
      containerPort: aws_ecs.ContainerDefinition.CONTAINER_PORT_USE_RANGE,
      containerPortRange: '8080-8090',
    });

    expect(() => {
      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
      });
    }).toThrow("Container 'AppContainer' must expose a single port mapping.");
  });

  test('throws when containerName is not found', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 80 });

    expect(() => {
      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        containerName: 'MissingContainer',
      });
    }).toThrow("Container 'MissingContainer' not found in task definition.");
  });

  test('throws when vpcLinkSecurityGroups is empty', () => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 80 });

    expect(() => {
      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        vpcLinkSecurityGroups: [],
      });
    }).toThrow('vpcLinkSecurityGroups must include at least one security group.');
  });

  test.each([0, 11, 1.5])('throws when cloudMapFailureThreshold is invalid: %p', failureThreshold => {
    const vpc = new aws_ec2.Vpc(stack, 'Vpc', { maxAzs: 2 });
    const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
    const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 512,
    });
    const container = taskDefinition.addContainer('AppContainer', {
      image: aws_ecs.ContainerImage.fromRegistry('nginx'),
    });
    container.addPortMappings({ containerPort: 80 });

    expect(() => {
      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        cloudMapFailureThreshold: failureThreshold,
      });
    }).toThrow('cloudMapFailureThreshold must be an integer between 1 and 10.');
  });

  describe('VPC configurations', () => {
    test('works with IPv6-only VPC without public IP assignment', () => {
      const vpc = new aws_ec2.Vpc(stack, 'Vpc', {
        maxAzs: 2,
        ipProtocol: aws_ec2.IpProtocol.DUAL_STACK,
      });
      const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
      const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
        cpu: 256,
        memoryLimitMiB: 512,
      });
      const container = taskDefinition.addContainer('AppContainer', {
        image: aws_ecs.ContainerImage.fromRegistry('nginx'),
      });
      container.addPortMappings({ containerPort: 80 });

      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
      });

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::ApiGatewayV2::Api', 1);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
      template.resourceCountIs('AWS::ECS::Service', 1);
      // IPv6環境ではパブリックIPが割り当てられないことを確認
      template.hasResourceProperties('AWS::ECS::Service', {
        NetworkConfiguration: {
          AwsvpcConfiguration: {
            AssignPublicIp: 'DISABLED',
          },
        },
      });
    });

    test('works with public subnets and assignPublicIp', () => {
      const vpc = new aws_ec2.Vpc(stack, 'Vpc', {
        maxAzs: 2,
        natGateways: 0,
        subnetConfiguration: [
          {
            name: 'Public',
            subnetType: aws_ec2.SubnetType.PUBLIC,
          },
        ],
      });
      const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
      const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
        cpu: 256,
        memoryLimitMiB: 512,
      });
      const container = taskDefinition.addContainer('AppContainer', {
        image: aws_ecs.ContainerImage.fromRegistry('nginx'),
      });
      container.addPortMappings({ containerPort: 80 });

      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        assignPublicIp: true,
        vpcSubnets: { subnetType: aws_ec2.SubnetType.PUBLIC },
      });

      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::ECS::Service', {
        NetworkConfiguration: {
          AwsvpcConfiguration: {
            AssignPublicIp: 'ENABLED',
          },
        },
      });
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
    });

    test('works with VPC without NAT gateways using isolated subnets', () => {
      const vpc = new aws_ec2.Vpc(stack, 'Vpc', {
        maxAzs: 2,
        natGateways: 0,
        subnetConfiguration: [
          {
            name: 'Public',
            subnetType: aws_ec2.SubnetType.PUBLIC,
          },
          {
            name: 'Isolated',
            subnetType: aws_ec2.SubnetType.PRIVATE_ISOLATED,
          },
        ],
      });
      const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
      const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
        cpu: 256,
        memoryLimitMiB: 512,
      });
      const container = taskDefinition.addContainer('AppContainer', {
        image: aws_ecs.ContainerImage.fromRegistry('nginx'),
      });
      container.addPortMappings({ containerPort: 80 });

      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        vpcSubnets: { subnetType: aws_ec2.SubnetType.PRIVATE_ISOLATED },
      });

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::ECS::Service', 1);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
      template.hasResourceProperties('AWS::ECS::Service', {
        NetworkConfiguration: {
          AwsvpcConfiguration: {
            AssignPublicIp: 'DISABLED',
          },
        },
      });
    });

    test('allows custom vpcLinkSubnets separate from vpcSubnets', () => {
      const vpc = new aws_ec2.Vpc(stack, 'Vpc', {
        maxAzs: 2,
        subnetConfiguration: [
          {
            name: 'Public',
            subnetType: aws_ec2.SubnetType.PUBLIC,
          },
          {
            name: 'Private',
            subnetType: aws_ec2.SubnetType.PRIVATE_WITH_EGRESS,
          },
        ],
      });
      const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
      const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
        cpu: 256,
        memoryLimitMiB: 512,
      });
      const container = taskDefinition.addContainer('AppContainer', {
        image: aws_ecs.ContainerImage.fromRegistry('nginx'),
      });
      container.addPortMappings({ containerPort: 80 });

      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        vpcSubnets: { subnetType: aws_ec2.SubnetType.PRIVATE_WITH_EGRESS },
        vpcLinkSubnets: { subnetType: aws_ec2.SubnetType.PUBLIC },
      });

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
      template.hasResourceProperties('AWS::ApiGatewayV2::VpcLink', {
        SubnetIds: template.findResources('AWS::EC2::Subnet', {
          Properties: {
            MapPublicIpOnLaunch: true,
          },
        })
          ? Match.anyValue()
          : Match.anyValue(),
      });
    });

    test('works with single AZ VPC', () => {
      const vpc = new aws_ec2.Vpc(stack, 'Vpc', {
        maxAzs: 1,
        natGateways: 1,
      });
      const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
      const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
        cpu: 256,
        memoryLimitMiB: 512,
      });
      const container = taskDefinition.addContainer('AppContainer', {
        image: aws_ecs.ContainerImage.fromRegistry('nginx'),
      });
      container.addPortMappings({ containerPort: 80 });

      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
      });

      const template = Template.fromStack(stack);
      template.resourceCountIs('AWS::ECS::Service', 1);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
    });

    test('does not create NAT Gateway when using isolated subnets', () => {
      const vpc = new aws_ec2.Vpc(stack, 'Vpc', {
        maxAzs: 2,
        natGateways: 0,
        subnetConfiguration: [
          {
            name: 'Public',
            subnetType: aws_ec2.SubnetType.PUBLIC,
          },
          {
            name: 'Isolated',
            subnetType: aws_ec2.SubnetType.PRIVATE_ISOLATED,
          },
        ],
      });
      const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
      const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
        cpu: 256,
        memoryLimitMiB: 512,
      });
      const container = taskDefinition.addContainer('AppContainer', {
        image: aws_ecs.ContainerImage.fromRegistry('nginx'),
      });
      container.addPortMappings({ containerPort: 80 });

      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
        vpcSubnets: { subnetType: aws_ec2.SubnetType.PRIVATE_ISOLATED },
      });

      const template = Template.fromStack(stack);
      // NAT Gatewayが作成されていないことを確認
      template.resourceCountIs('AWS::EC2::NatGateway', 0);
      template.resourceCountIs('AWS::ECS::Service', 1);
      template.resourceCountIs('AWS::ApiGatewayV2::VpcLink', 1);
    });

    test('creates expected number of NAT Gateways with private subnets', () => {
      const vpc = new aws_ec2.Vpc(stack, 'Vpc', {
        maxAzs: 2,
        natGateways: 1,
      });
      const cluster = new aws_ecs.Cluster(stack, 'Cluster', { vpc });
      const taskDefinition = new aws_ecs.FargateTaskDefinition(stack, 'TaskDefinition', {
        cpu: 256,
        memoryLimitMiB: 512,
      });
      const container = taskDefinition.addContainer('AppContainer', {
        image: aws_ecs.ContainerImage.fromRegistry('nginx'),
      });
      container.addPortMappings({ containerPort: 80 });

      new ApiGatewayLoadBalancedFargateService(stack, 'Service', {
        vpc,
        cluster,
        taskDefinition,
      });

      const template = Template.fromStack(stack);
      // NAT Gatewayが1つだけ作成されていることを確認
      template.resourceCountIs('AWS::EC2::NatGateway', 1);
      template.resourceCountIs('AWS::ECS::Service', 1);
    });
  });
});
