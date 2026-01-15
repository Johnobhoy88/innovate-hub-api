# Xano & WeWeb Best Practices Guide

## Working with Xano

### Managing Our Environments

#### Set up Environments and Data Sources

1.  **Create Data Sources Matching Environments**
    We set up distinct database data sources that directly correspond to our environments. The naming should be consistent:
    *   `dev`
    *   `staging`
    *   `prod`
    This structure ensures a clear 1-to-1 match between our WeWeb environments and our backend data sources.

2.  **Maintain Independent Data**
    Each data source (`dev`, `staging`, `prod`) will maintain its own independent data. This is critical for allowing our team to develop and test changes in the `dev` and `staging` environments without any risk of affecting the live production data.

3.  **Environment-Specific Notes (WeWeb)**
    *   The WeWeb editor will always connect to and use the `dev` environment's data source.
    *   If we have a `staging` environment set up in our project, it will connect to the `staging` data source.
    *   Our live, published application (`prod`) will, by default, connect to the `prod` data source.

### Organizing Our APIs

#### Folders and URL structure

*   APIs automatically group by the first part of the URL (`/v1/users`, `/v1/products`, `/v1/orders`)
*   We include versioning in our URLs from the start (`/v1/`, `/v2/`) to handle future changes
*   We plan our URLs carefully - changing them later breaks existing connections
*   When we need breaking changes, we create new versions (`/v2/users`) and deprecate old ones gradually
*   We create folders to group by CORS requirements AND database tables (examples):
    *   `Public - Users` folder: user-related endpoints with open CORS (user profiles, public data)
    *   `Public - Products` folder: product-related endpoints with open CORS (catalog, search)
    *   `Web App - Users` folder: user management for our WeWeb frontend (restricted origins)
    *   `Web App - Orders` folder: order processing for our WeWeb frontend
    *   `Admin - Users` folder: user administration endpoints (most restrictive CORS)
    *   `Admin - Analytics` folder: reporting and analytics endpoints
    *   `Third-party Integrations - Payments` folder: payment webhooks and external APIs
*   CORS settings apply automatically to the entire folder - we can't change this
*   We use folder tags to identify database relationships: `#users-table`, `#products-table`, `#orders-table`
*   This way we can search by database table across different CORS folders
*   We apply additional functional tags at the folder level - all APIs inherit the tags

`/user/v2/delete/123`, `/user/v2/123/delete`, `/order/v2/123/update`, `/user/v2`

#### Middleware

Set up middleware strategically for access control

*   **Role-based level**: Middleware for different user types and permissions
    *   Admin middleware: `check_admin_role`, `audit_admin_actions`
    *   User middleware: `authenticate_user`, `check_user_permissions`
*   **Ownership-based level**: Middleware for resource ownership and data access
    *   `check_resource_owner` - ensure users can only access their own data
    *   `validate_team_access` - check if user belongs to the team/organization
    *   `check_subscription_access` - verify user's plan allows this feature
*   **Individual API level**: Specific endpoint needs (file upload validation, payment processing)
*   ⚠️ **Note**: Folder-based middleware inheritance would be ideal - all APIs in a folder could automatically inherit the folder's middleware without manual setup. However, this appears to be a premium feature that may not be available on all plans

#### Tags

Use tags for additional organization beyond folders

*   We tag our database tables, APIs, and functions for cross-cutting concerns
*   We establish a structured tagging system from day one:

**Page & Feature Tags (prefix: `page-****`)**
*   `page-login`, `page-signup`, `page-dashboard`, `page-profile`, `page-settings`
*   `page-checkout`, `page-cart`, `page-product-detail`, `page-search-results`
*   `page-admin-users`, `page-admin-reports`, `page-onboarding-welcome`
*   Use the actual page names from your WeWeb frontend for easy connection

**Status & Lifecycle Tags (prefix: `status-****`)**
*   `status-draft`, `status-testing`, `status-live`, `status-deprecated`
*   `status-breaking-change`, `status-needs-review`

**Performance & Technical Tags (prefix: `perf-****`)**
*   `perf-heavy`, `perf-cached`, `perf-rate-limited`, `perf-batch-required`
*   `perf-real-time`, `perf-background-job`

**Integration Tags (prefix: `int-****`)**
*   `int-stripe`, `int-sendgrid`, `int-aws`, `int-google`, `int-webhook`

**Priority & Criticality Tags (prefix: `crit-****`)**
*   `crit-high`, `crit-medium`, `crit-low`
*   `crit-revenue`, `crit-security`, `crit-compliance`

#### API Function Stack

**Use built-in pagination in our APIs**
*   Xano handles offset, page-based, and cursor pagination automatically
*   It gives us total counts and page info without extra work

**Create reusable functions for common logic**
*   We build function stacks for stuff we do repeatedly across multiple APIs
*   We use them for complex validation that the basic field validation can't handle
*   We use them for common business logic (calculating prices, formatting data, sending notifications)
*   We document what each function does and what it expects
*   This keeps our individual APIs clean and maintainable

**Use addons to join related table data**
*   We use addons to pull in data from related tables without separate API calls
*   Example: When querying users, we can addon their profile info, subscription details, and recent orders
*   This reduces the number of requests our frontend needs to make
*   We can nest related data under custom keys for better organization

**Always filter returned data carefully**
*   We only return the data fields that the frontend actually needs
*   We hide sensitive information (passwords, internal IDs, private keys) from API responses
*   We use different response structures for different user roles (admin vs regular user)
*   We document what each API returns so frontend developers know what to expect
*   This improves performance and maintains security

### Optional: Automated Testing Setup

**Set up unit tests for our APIs**
*   We create test function stacks that call our main API endpoints
*   We test with different input data (valid, invalid, edge cases)
*   We set up expected response formats and error codes
*   We run these tests before pushing changes to live branches

**Create workflow tests for critical paths**
*   We test complete user flows (signup → login → create data → update → delete)
*   We test permission scenarios (what admin can do vs regular users)
*   We test data relationships (what happens when we delete a parent record)
*   We document expected behavior for each workflow

**Automated testing workflow**
*   We run unit tests whenever we update an API endpoint
*   We create a "test" branch that runs all our test functions
*   We set up notifications when tests fail
*   This saves us hours of manual testing and catches breaking changes early

### Database Field Naming Conventions

#### Core Principles
*   We use lowercase field names with underscores consistently (`user_id`, `created_at`, `first_name`)
*   This is the best practice for avoiding SQL complications entirely
*   Lowercase with underscores (`first_name`) works cleanly in both the visual builder and raw SQL
*   This becomes critical when we're building complex APIs that need custom SQL queries

#### Field Naming Conventions Reference Table

| Pattern | Convention | Examples | Notes |
| :--- | :--- | :--- | :--- |
| **Case Style** | `snake_case` always | `user_id`, `first_name`, `created_at` | Never use camelCase or PascalCase |
| **Primary Keys** | `id` | `id` | Always just `id`, not `user_id` in the users table |
| **Foreign Keys** | `tablename_id` | `customer_id`, `workspace_id`, `order_id` | Singular table name + `_id` |
| **Timestamps** | `action_at` | `created_at`, `updated_at`, `deleted_at`, `published_at` | Use `_at` suffix for full datetime |
| **Dates Only** | `action_date` or `action_on` | `scheduled_date`, `due_date`, `hired_on`, `birth_date` | No time component, just the date |
| **Time Only** | `action_time` | `start_time`, `end_time`, `event_time` | When you need time precision |
| **Booleans** | adjective or verb | `active`, `verified`, `deleted`, `requires_po`, `receive_marketing` | No `is_` prefix, use positive naming when possible |
| **Counts** | `noun_count` | `login_count`, `retry_count`, `view_count`, `item_count` | Use `_count` suffix for integer counters |
| **Status Fields** | `noun_status` | `order_status`, `payment_status`, `job_status` | Add context if multiple statuses exist |
| **Type Fields** | `noun_type` | `customer_type`, `payment_type`, `account_type`, `asset_type` | Add context to avoid ambiguity |
| **Money/Currency** | `amount` or `price_context` | `total_amount`, `price_per_unit`, `purchase_price`, `sale_price` | Be specific about what the price represents |
| **Measurements** | `measurement` + `measurement_unit` | `weight` + `weight_unit`, `distance` + `distance_unit` | Keep unit in separate field for flexibility |
| **Multiple Measurements** | `context_measurement` + `unit` | `gross_weight`, `net_weight`, `tare_weight` + `weight_unit` | Share the unit field when possible |
| **User References** | `action_by` | `created_by`, `updated_by`, `approved_by`, `assigned_by` | Use `_by` suffix for user who performed action |
| **Durations** | `duration_unit` | `duration_seconds`, `duration_minutes`, `session_duration_ms` | Include unit in name for clarity |
| **Names** | `context_name` | `first_name`, `last_name`, `company_name`, `display_name` | Be specific about what kind of name |
| **Addresses** | `context_address` | `billing_address`, `shipping_address`, `home_address` | Specify address purpose |
| **Contact Info** | `specific_field` | `email`, `phone`, `mobile`, `fax`, `website` | Be specific, avoid generic `contact` |
| **Descriptions** | `description` or `context_description` | `description`, `job_description`, `product_description` | Add context if multiple descriptions exist |
| **Notes** | `notes` or `context_notes` | `notes`, `internal_notes`, `customer_notes`, `delivery_notes` | Plural form |
| **Codes** | `context_code` | `postal_code`, `country_code`, `product_code`, `voucher_code` | Use `_code` suffix |
| **Numbers** | `context_number` | `phone_number`, `account_number`, `invoice_number`, `tracking_number` | Use `_number` suffix |
| **Percentages** | `noun_percentage` or `noun_rate` | `tax_percentage`, `discount_rate`, `commission_rate` | Store as decimal (0.15 for 15%) |
| **Arrays/Lists** | `plural_noun` | `tags`, `categories`, `interests`, `permissions` | Use plural form |
| **JSON Objects** | `noun_data` or `noun_config` | `metadata`, `settings_data`, `config`, `preferences` | Indicate it's structured data |
| **File/Image** | `noun` or `context_noun` | `avatar`, `logo`, `photo`, `contract_document`, `invoice_pdf` | Describe what the file represents |
| **Flags** | verb or adjective | `enabled`, `disabled`, `locked`, `archived`, `featured` | Use action or state words |
| **Priorities** | `priority` or `context_priority` | `priority`, `task_priority`, `urgency_level` | Use consistent scale (1-5, low/med/high) |
| **Sequences** | `noun_number` or `position` | `order_number`, `sequence_number`, `sort_order`, `position` | For ordering/sorting |
| **Relationships** | `parent_id` or `related_id` | `parent_id`, `parent_category_id`, `related_order_id` | Make hierarchy clear |

#### Additional Guidelines

*   **Avoid abbreviations** unless they're universally understood (`id`, `url`, `vat`, `po`)
*   **Be specific over generic**: `customer_email` is better than `email` in a multi-purpose table
*   **Consistency is king**: If you use `created_at` in one table, use it everywhere, not `creation_date` elsewhere
*   **Context matters**: If `status` appears in multiple related tables, add context: `order_status`, `payment_status`
*   **Positive over negative**: Use `active` instead of `inactive`, `enabled` instead of `disabled` (as the field name)
*   **Document special cases**: If you break a convention, document why in your schema comments

## Working with WeWeb

### Styling

#### Set up design system variables first

*   We create CSS variables for typography, colors, and spacing before building components
*   **Typography variables**: `--font-heading`, `--font-body`, `--text-xl`, `--text-lg`, `--text-base`, `--text-sm`
*   **Color variables**: `--primary`, `--secondary`, `--accent`, `--neutral-100` to `--neutral-900`, `--success`, `--warning`, `--error`
*   **Spacing variables**: `--space-xs`, `--space-sm`, `--space-md`, `--space-lg`, `--space-xl`, `--space-2xl`
*   We define these in WeWeb's global CSS settings so they're available throughout the app
*   This ensures consistent design and makes theme changes much easier later

### Data and Workflows

#### Use Collections for data display

*   This is preferred method for displaying data - we don't need to always create variables
*   Collections automatically update with every fetch, keeping our UI synchronized with backend data
*   **Important**: We keep "Fetches data automatically" OFF by default
*   We only turn on automatic fetching when we're sure the data needs to appear immediately on page load
*   This prevents unnecessary API calls on pages where the data isn't immediately needed
*   We can trigger collection fetching manually with user actions (button clicks, form submissions, etc.)
