terraform {
  required_version = ">= 1.11" # Write-only arguments keep the secrets out of the state.

  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.75" }
    random = { source = "hashicorp/random", version = "~> 3.9" }
  }

  # terraform init -backend-config="bucket=..." -backend-config="region=..."
  backend "s3" {
    key          = "taskflow/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "taskflow", Environment = var.environment, ManagedBy = "terraform" }
  }
}
