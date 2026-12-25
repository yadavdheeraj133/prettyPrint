
const path = require('path');

require('dotenv').config({
    path: path.resolve(__dirname, '../.env')
});

const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const cors = require('cors');

const healthroute = require('./src/routes/health.route.js');
const shoproute = require('./src/routes/shop.route.js');
const priceListRoute = require('./src/routes/priceList.route.js');
const orderRoute = require('./src/routes/order.route.js');
const userRoute = require('./src/routes/user.route.js');
const paymentRoute = require('./src/routes/payments.route.js');
const invoiceRoute = require('./src/routes/invoice.route.js');

const loggerRoute = require('./src/middleware/logger.js');
const { notFound, errorHandler } = require('./src/middleware/errorHandler.js');

const app = express();
app.set('trust proxy', 1);

// Middleware
app.use(express.json());
app.use(helmet());

app.use(cors({
   origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true
}));

app.use(cookieParser());

// Routes
app.use('/', loggerRoute);
app.use('/api/health', healthroute);
app.use('/api/shops', shoproute);
app.use('/api/priceList', priceListRoute);
app.use('/api/order', orderRoute);
app.use('/api/auth', userRoute);
app.use('/api/payment', paymentRoute);
app.use('/api/invoice', invoiceRoute);

// Error handling
app.use(notFound);
app.use(errorHandler);

module.exports = app;
