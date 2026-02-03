import {
  CfnOutput,
  Duration,
  Names,
  Token,
  aws_apigatewayv2 as apigwv2,
  aws_ec2 as ec2,
  aws_ecs as ecs,
  aws_servicediscovery as servicediscovery,
} from 'aws-cdk-lib';
import { HttpServiceDiscoveryIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Construct } from 'constructs';

/**
 * Properties for defining an ApiGatewayLoadBalancedFargateService.
 */
export interface ApiGatewayLoadBalancedFargateServiceProps {
  /**
   * The ECS task definition of the Fargate service.
   */
  readonly taskDefinition: ecs.TaskDefinition;
  /**
   * The VPC for the ECS cluster.
   */
  readonly vpc: ec2.IVpc;
  /**
   * Subnets for the ECS tasks.
   *
   * @default - Public subnets if `assignPublicIp` is set, otherwise the first available one of Private, Isolated, Public, in that order.
   */
  readonly vpcSubnets?: ec2.SubnetSelection;
  /**
   * The ECS Cluster.
   */
  readonly cluster: ecs.ICluster;
  /**
   * The desired number of instantiations of the task definition to keep running on the service.
   *
   * @default - When creating the service, default is 1; when updating the service,
   * default uses the current task number.
   */
  readonly desiredCount?: number;
  /**
   * Whether the service should assign public IP addresses to tasks.
   *
   * @default - No public IPs are assigned.
   */
  readonly assignPublicIp?: boolean;
  /**
   * The security groups to associate with the service.
   *
   * @default - A new security group is created.
   */
  readonly securityGroups?: ec2.ISecurityGroup[];
  /**
   * The capacity provider strategies for the service.
   *
   * @default - No capacity provider strategy is set.
   */
  readonly capacityProviderStrategies?: ecs.CapacityProviderStrategy[];
  /**
   * The discovery name of the Cloud Map service.
   *
   * @default 'default'
   */
  readonly discoveryName?: string;
  /**
   * An existing Cloud Map private DNS namespace to register the service into.
   *
   * @default - A new private DNS namespace is created.
   */
  readonly cloudMapNamespace?: servicediscovery.IPrivateDnsNamespace;
  /**
   * Namespace name to use when creating a new private DNS namespace.
   *
   * @default - A unique name derived from the construct path with `.local` suffix.
   */
  readonly cloudMapNamespaceName?: string;
  /**
   * DNS record type for the Cloud Map service.
   *
   * @default DnsRecordType.SRV
   */
  readonly dnsRecordType?: servicediscovery.DnsRecordType;
  /**
   * DNS TTL for the Cloud Map service.
   *
   * @default Duration.seconds(10)
   */
  readonly dnsTtl?: Duration;
  /**
   * Failure threshold for Cloud Map custom health checks.
   *
   * @default 1
   */
  readonly cloudMapFailureThreshold?: number;
  /**
   * The name of the container to use when registering with Cloud Map.
   *
   * @default - Uses the default container of the task definition.
   */
  readonly containerName?: string;
  /**
   * The container port to register with Cloud Map and allow from the VPC Link.
   *
   * @default - Uses the first port mapping of the selected container.
   */
  readonly containerPort?: number;
  /**
   * Subnets for the VPC Link.
   *
   * @default - Uses `vpcSubnets` when provided, otherwise private subnets with egress.
   */
  readonly vpcLinkSubnets?: ec2.SubnetSelection;
  /**
   * Security groups to associate with the VPC Link.
   *
   * @default - A new security group is created.
   */
  readonly vpcLinkSecurityGroups?: ec2.ISecurityGroup[];
}

/**
 * A construct that provisions an HTTP API with a VPC Link to an ECS Fargate Service via Cloud Map.
 */
export class ApiGatewayLoadBalancedFargateService extends Construct {
  /**
   * The Fargate service created by this construct.
   */
  public readonly service: ecs.FargateService;

  /**
   * The HTTP API created by this construct.
   */
  public readonly api: apigwv2.HttpApi;

  /**
   * The VPC Link created by this construct.
   */
  public readonly vpcLink: apigwv2.VpcLink;

  /**
   * The Cloud Map namespace used by this construct.
   */
  public readonly cloudMapNamespace: servicediscovery.IPrivateDnsNamespace;

  /**
   * The Cloud Map service used by this construct.
   */
  public readonly cloudMapService: servicediscovery.IService;

  constructor(scope: Construct, id: string, props: ApiGatewayLoadBalancedFargateServiceProps) {
    super(scope, id);

    if (props.cloudMapNamespace && props.cloudMapNamespaceName) {
      throw new Error('Specify only one of cloudMapNamespace or cloudMapNamespaceName.');
    }
    if (props.vpcLinkSecurityGroups && props.vpcLinkSecurityGroups.length === 0) {
      throw new Error('vpcLinkSecurityGroups must include at least one security group.');
    }

    const failureThreshold = props.cloudMapFailureThreshold ?? 1;
    if (!Token.isUnresolved(failureThreshold)) {
      if (!Number.isInteger(failureThreshold) || failureThreshold < 1 || failureThreshold > 10) {
        throw new Error('cloudMapFailureThreshold must be an integer between 1 and 10.');
      }
    }

    const discoveryName = props.discoveryName ?? 'default';
    const dnsRecordType = props.dnsRecordType ?? servicediscovery.DnsRecordType.SRV;

    this.cloudMapNamespace =
      props.cloudMapNamespace ??
      new servicediscovery.PrivateDnsNamespace(this, 'Namespace', {
        vpc: props.vpc,
        name: this.renderNamespaceName(props.cloudMapNamespaceName),
      });

    if (this.cloudMapNamespace.type !== servicediscovery.NamespaceType.DNS_PRIVATE) {
      throw new Error('cloudMapNamespace must be a private DNS namespace.');
    }

    this.cloudMapService = new servicediscovery.Service(this, 'DiscoveryService', {
      namespace: this.cloudMapNamespace,
      name: discoveryName,
      dnsRecordType,
      dnsTtl: props.dnsTtl ?? Duration.seconds(10),
      customHealthCheck: {
        failureThreshold,
      },
    });

    const containerSelection = this.resolveContainerSelection(
      props.taskDefinition,
      props.containerName,
      props.containerPort,
    );

    this.service = new ecs.FargateService(this, 'FargateService', {
      taskDefinition: props.taskDefinition,
      cluster: props.cluster,
      vpcSubnets: props.vpcSubnets,
      desiredCount: props.desiredCount,
      assignPublicIp: props.assignPublicIp,
      securityGroups: props.securityGroups,
      capacityProviderStrategies: props.capacityProviderStrategies,
    });

    this.service.associateCloudMapService({
      service: this.cloudMapService,
      container: containerSelection.container,
      containerPort: containerSelection.containerPort,
    });

    const vpcLinkSecurityGroups = props.vpcLinkSecurityGroups ?? [
      new ec2.SecurityGroup(this, 'VpcLinkSecurityGroup', {
        vpc: props.vpc,
      }),
    ];

    for (const securityGroup of vpcLinkSecurityGroups) {
      this.service.connections.allowFrom(securityGroup, ec2.Port.tcp(containerSelection.containerPort));
    }

    this.vpcLink = new apigwv2.VpcLink(this, 'VpcLink', {
      vpc: props.vpc,
      subnets: props.vpcLinkSubnets ?? props.vpcSubnets,
      securityGroups: vpcLinkSecurityGroups,
    });

    this.api = new apigwv2.HttpApi(this, 'HttpApi', {
      defaultIntegration: new HttpServiceDiscoveryIntegration('ServiceDiscoveryIntegration', this.cloudMapService, {
        vpcLink: this.vpcLink,
      }),
    });

    new CfnOutput(this, 'ApiEndpoint', { value: this.api.apiEndpoint });
  }

  private resolveContainerSelection(
    taskDefinition: ecs.TaskDefinition,
    containerName?: string,
    containerPort?: number,
  ): { container: ecs.ContainerDefinition; containerPort: number } {
    let container: ecs.ContainerDefinition | undefined;
    if (containerName) {
      container = taskDefinition.findContainer(containerName);
      if (!container) {
        throw new Error(`Container '${containerName}' not found in task definition.`);
      }
    } else {
      container = taskDefinition.defaultContainer;
      if (!container) {
        throw new Error('Task definition must include a container to register with Cloud Map.');
      }
    }

    if (containerPort === ecs.ContainerDefinition.CONTAINER_PORT_USE_RANGE) {
      throw new Error('Container port ranges are not supported for Cloud Map registrations.');
    }

    const resolvedPort = containerPort ?? this.inferContainerPort(container);
    const portMapping = container.findPortMapping(resolvedPort, ecs.Protocol.TCP);

    if (!portMapping) {
      throw new Error(`Container '${container.containerName}' must map TCP port ${resolvedPort}.`);
    }
    if (portMapping.containerPortRange) {
      throw new Error('Container port ranges are not supported for Cloud Map registrations.');
    }

    return { container, containerPort: resolvedPort };
  }

  private inferContainerPort(container: ecs.ContainerDefinition): number {
    const portMappings = container.portMappings;
    if (portMappings.length === 0) {
      throw new Error(`Container '${container.containerName}' must have at least one port mapping.`);
    }

    const portMapping = portMappings[0];
    if (
      portMapping.containerPortRange ||
      portMapping.containerPort === ecs.ContainerDefinition.CONTAINER_PORT_USE_RANGE
    ) {
      throw new Error(`Container '${container.containerName}' must expose a single port mapping.`);
    }

    return portMapping.containerPort;
  }

  private renderNamespaceName(overrideName?: string): string {
    if (overrideName) {
      return overrideName;
    }

    const rawName = Names.uniqueId(this)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-');
    const trimmed = rawName.replace(/^-+/, '').replace(/-+$/, '');
    const label = trimmed.slice(0, 63).replace(/-+$/, '');
    const safeLabel = label.length > 0 ? label : 'namespace';
    return `${safeLabel}.local`;
  }
}
