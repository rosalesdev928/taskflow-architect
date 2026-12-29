variable "region" {
  type    = string
  default = "us-east-1"
}

variable "environment" {
  type    = string
  default = "production"
}

variable "image_tag" {
  type        = string
  description = "Tag of the images to run, such as the commit. Tags are immutable."

  validation {
    condition     = var.image_tag != "latest"
    error_message = "Use a specific tag, so that a rollback has something to go back to."
  }
}

variable "high_availability" {
  type        = bool
  default     = false
  description = "Survives the loss of a zone: replicas of every service and store. Costs about three times more."
}

variable "domain" {
  type        = object({ name = string, certificate_arn = string })
  default     = null
  description = "Own domain, with its ACM certificate in us-east-1. Without it, CloudFront provides one."
}

variable "alarm_email" {
  type        = string
  default     = null
  description = "Receives the alarms. The address must confirm the subscription."
}
