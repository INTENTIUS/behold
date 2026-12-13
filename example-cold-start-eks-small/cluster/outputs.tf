output "cluster_name" {
  value = aws_eks_cluster.main.name
}

output "namespace" {
  value = local.namespace
}

output "service_account" {
  value = local.service_account
}

output "tracker_role_arn" {
  value = aws_iam_role.tracker.arn
}

output "uploads_bucket" {
  value = aws_s3_bucket.uploads.bucket
}

output "jobs_queue_url" {
  value = aws_sqs_queue.jobs.url
}
