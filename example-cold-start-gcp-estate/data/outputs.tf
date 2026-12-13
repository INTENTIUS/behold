output "bucket_names" {
  value = { for key, bucket in google_storage_bucket.this : key => bucket.name }
}

output "orders_database_name" {
  value = google_firestore_database.orders.name
}

output "curated_dataset_id" {
  value = google_bigquery_dataset.curated.dataset_id
}
