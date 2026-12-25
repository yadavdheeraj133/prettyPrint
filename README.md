# PrettyPrint

**A smart print-ordering and queue-management platform for local print shops.**

PrettyPrint connects customers with nearby printing (Xerox) shops through a simple digital workflow. Customers can upload documents, select a shop, receive automatic pricing, and track their order using a token number. Shop owners can manage incoming orders and monitor their printing queue in real time.

The platform is designed to make local printing more convenient for customers and easier to manage for shop owners.

## Key Features

### For Customers
- **User Authentication:** Sign up, log in, refresh sessions, and securely log out.
- **Find Nearby Shops:** Discover printing shops based on location.
- **Document Upload:** Upload PDF files and supported images for printing.
- **Automatic Pricing:** Get an estimated printing price based on the selected shop's price list.
- **Order Management:** Create orders and track their status.
- **Token-Based Queue:** Receive a unique token number for your order.
- **Payments and Invoices:** Create payments and generate invoices for paid orders.

### For Shop Owners
- **Shop Management:** Create and manage shop information.
- **Price List Management:** Set, update, retrieve, and lock printing prices.
- **Order Management:** View incoming orders and manage their status.
- **Live Queue:** Monitor the printing queue through real-time updates.
- **Customer Management:** Manage shop-related customer restrictions.

### Security and Reliability
- JWT-based access and refresh token authentication.
- Password hashing and password-reset functionality.
- Protected API routes.
- Database-backed order and payment records.
- Redis integration.
- Temporary document storage with deletion after printing.

## How It Works

1. A customer creates an account and logs in.
2. The customer finds a nearby printing shop.
3. The customer uploads a PDF or supported image.
4. PrettyPrint calculates the estimated price using the shop's configured price list.
5. The customer places an order and receives a token number.
6. The shop receives the order and manages its queue.
7. The customer can follow the order status.
8. After printing, the uploaded document is deleted according to the application's file lifecycle.

## Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | Backend runtime |
| Express.js | REST API |
| PostgreSQL | Relational database |
| Redis | Caching and supporting application services |
| Socket.IO | Real-time communication |
| JWT | Authentication |
| Docker | Containerization |
| Nginx | Reverse proxy |
| React / Vite | Frontend application |

## Project Structure

```text
PrettyPrint/
├── backend/          # Backend application and API
├── frontend/         # Frontend application
├── shared/           # Shared code
├── nginx/            # Nginx configuration
├── test/             # Application tests
├── loadtest/         # Load-testing resources
├── Dockerfile        # Application container setup
├── docker-compose.yml
├── package.json
├── package-lock.json
├── .env.example      # Environment variable template
└── README.md
```

## Getting Started

### Prerequisites

Make sure you have installed:

- Docker
- Docker Compose

### 1. Clone the repository

```bash
git clone <YOUR_REPOSITORY_URL>
cd PrettyPrint
```

### 2. Configure environment variables

Create a `.env` file in the project root using `.env.example` as a reference.

```bash
cp .env.example .env
```

Update the values in `.env` according to your local environment.

**Important:** Never commit your real `.env` file or expose database passwords, email credentials, or JWT secrets.

### 3. Start the application

Build and start the application services:

```bash
docker compose up --build
```

### 4. Check the API

The API is available at:

```text
http://localhost:8000
```

Check the application health endpoint:

```bash
curl http://localhost:8000/api/health
```

## Main API Routes

| Endpoint | Description |
|---|---|
| `/api/auth` | Signup, login, token refresh, logout, and password reset |
| `/api/shops` | Create shops, list shops, and find nearby shops |
| `/api/priceList` | Create, update, retrieve, and lock shop price lists |
| `/api/order` | Create and manage orders, update status, preview and download files |
| `/api/payment` | Create payments for orders |
| `/api/invoice` | Generate invoices for paid orders |
| `/api/health` | Check server, database, and system health |

## Running Tests

The project includes a backend test suite and separate load-testing resources.

Run the tests using the scripts configured in the project's package files.

Make sure you use a dedicated test environment and test database. Never run tests against production data.

## Production Deployment

PrettyPrint includes infrastructure for containerized deployment and production preparation.

The deployment stack includes:

- **Docker:** Packages the application and its supporting services.
- **Docker Compose:** Coordinates the application, PostgreSQL, and Redis services.
- **PM2 / Cluster:** Supports process management and multi-core execution.
- **Nginx:** Handles incoming traffic as a reverse proxy.
- **VPS:** Provides a server environment for hosting the application.

Production deployment requires correctly configured environment variables, secure credentials, database setup, and server configuration.

## Project Goals

PrettyPrint aims to simplify the traditional local printing process by bringing document submission, pricing, order tracking, and shop queue management into one platform.

The goal is to help customers save time while giving local print shops a more organized way to handle orders.

---

**PrettyPrint** — Making local printing simpler, faster, and more organized.