output "role_arns" {
  value = { for key, role in aws_iam_role.this : key => role.arn }
}

output "app_instance_profile_name" {
  value = aws_iam_instance_profile.app.name
}

output "settings_key_alias" {
  value = aws_kms_alias.settings.name
}
