import { Composite } from "@intentius/chant";
import { AWS, EcsService, LogGroup, Queue, Ref, Role, RolePolicy, TaskDefinition } from "@intentius/chant-lexicon-aws";
import { taskTrust } from "./trust";
import { prodTags } from "./tags";

export interface ServiceProps {
  name: string;
  /** The container image the task runs. */
  image: string;
  subnetIds: string[];
  securityGroupIds: string[];
  /** The bucket the service reads and writes. */
  dataBucket: unknown;
  boundaryArn: string;
  /** The platform key, for the log group and the dead-letter queue. */
  kmsKeyArn: string;
  /** The key for the work queue. Without one the queue is not encrypted. */
  queueKmsKeyArn?: string;
}

/** One service: a task and its service, with a role, log group, work queue and dead-letter queue. */
export const Service = Composite<ServiceProps>((props) => {
  const role = new Role({
    RoleName: `${props.name}-role`,
    AssumeRolePolicyDocument: taskTrust,
    PermissionsBoundary: props.boundaryArn,
    Tags: prodTags,
  });

  const logs = new LogGroup({
    LogGroupName: `/service/${props.name}`,
    RetentionInDays: 14,
    KmsKeyId: props.kmsKeyArn,
    Tags: prodTags,
  });

  const dead = new Queue({
    QueueName: `${props.name}-dead`,
    KmsMasterKeyId: props.kmsKeyArn,
    Tags: prodTags,
  });

  const redrive = { deadLetterTargetArn: dead.Arn, maxReceiveCount: 5 };

  const work = new Queue({
    QueueName: `${props.name}-work`,
    VisibilityTimeout: 60,
    KmsMasterKeyId: props.queueKmsKeyArn,
    SqsManagedSseEnabled: false,
    RedrivePolicy: redrive,
    Tags: prodTags,
  });

  const readsQueue = {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Action: ["sqs:GetQueueUrl", "sqs:ReceiveMessage", "sqs:DeleteMessage"],
        Resource: work.Arn,
      },
    ],
  };

  const policy = new RolePolicy({
    PolicyName: `${props.name}-inline`,
    RoleName: Ref(role),
    PolicyDocument: readsQueue,
  });

  const environment = [
    { Name: "QUEUE_URL", Value: work.QueueUrl },
    { Name: "DATA_BUCKET", Value: props.dataBucket },
    { Name: "WEBHOOK_URL", Value: "{{resolve:secretsmanager:shop-prod/webhook-url}}" },
  ];
  const logging = {
    LogDriver: "awslogs",
    Options: { "awslogs-group": Ref(logs), "awslogs-region": AWS.Region, "awslogs-stream-prefix": "app" },
  };
  const containers = [
    { Name: "app", Image: props.image, Essential: true, Environment: environment, LogConfiguration: logging },
  ];

  const task = new TaskDefinition({
    Family: props.name,
    NetworkMode: "awsvpc",
    RequiresCompatibilities: ["FARGATE"],
    Cpu: "256",
    Memory: "512",
    TaskRoleArn: role.Arn,
    ExecutionRoleArn: role.Arn,
    ContainerDefinitions: containers,
    Tags: prodTags,
  });

  const placement = {
    AwsvpcConfiguration: {
      Subnets: props.subnetIds,
      SecurityGroups: props.securityGroupIds,
      AssignPublicIp: "ENABLED",
    },
  };

  const run = new EcsService({
    ServiceName: props.name,
    TaskDefinition: Ref(task),
    LaunchType: "FARGATE",
    DesiredCount: 1,
    NetworkConfiguration: placement,
    Tags: prodTags,
  });

  return { role, policy, logs, work, dead, task, run };
}, "Service");
