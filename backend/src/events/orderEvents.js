
const eventEmitter = require('events');
const orderModel = require('../model/order.model')
const ownershipModel = require('../model/ownershipCheck.model');

const orderEmitter = new eventEmitter();

// Refresh shop order queue
const updateShopQueue = async (io, shopId) => {
    try {
        const orders = await orderModel.getOrdersByShop(shopId);

        io.to(`shop_${shopId}`).emit('shopQueueUpdated', {
            shop_id: shopId,
            orders
        });
    } catch (err) {
        console.error('Failed to update shop queue:', err);
    }
};

const setOrderEvent = (io) => {

    io.on("connection", (socket) => {
        console.log("authenticated client connected", socket.user.id);

        // Allow only the authenticated shop owner to join their shop room
        socket.on("joinShop", async (shopId) => {
            try {
                if (socket.user.role !== 'owner') {
                    return socket.emit('roomJoinError', {
                        message: 'Only shop owners can join shop rooms'
                    });
                }

                const id = Number(shopId);

                if (!Number.isSafeInteger(id) || id <= 0) {
                    return socket.emit('roomJoinError', {
                        message: 'Invalid shop ID'
                    });
                }

                const isOwner = await ownershipModel.isShopOwner(
                    id,
                    socket.user.id
                );

                if (!isOwner) {
                    return socket.emit('roomJoinError', {
                        message: 'You are not authorized to join this shop'
                    });
                }

                socket.join(`shop_${id}`);

                console.log(`Socket ${socket.id} joined shop_${id}`);

                socket.emit('roomJoined', {
                    room: `shop_${id}`
                });

            } catch (err) {
                console.error('Shop room authorization failed:', err);

                socket.emit('roomJoinError', {
                    message: 'Unable to join shop room'
                });
            }
        });

        // Allow customers to join only their own customer room
        socket.on("joinCustomer", (customerId) => {
            const id = Number(customerId);

            if (
                socket.user.role !== 'customer' ||
                !Number.isSafeInteger(id) ||
                id !== socket.user.id
            ) {
                return socket.emit('roomJoinError', {
                    message: 'You are not authorized to join this customer room'
                });
            }

            socket.join(`customer_${id}`);

            console.log(`Socket ${socket.id} joined customer_${id}`);

            socket.emit('roomJoined', {
                room: `customer_${id}`
            });
        });

        socket.on("disconnect", () => {
            console.log("client disconnected", socket.id);
        });
    });

    // New order notification
    orderEmitter.on("orderCreated", async (order) => {
        console.log("new order created", order.id);

        io.to(`shop_${order.shop_id}`).emit("orderCreated", order);

        await updateShopQueue(io, order.shop_id);
    });

    // Order status update notification
    orderEmitter.on("orderStatusUpdated", async (order) => {
        console.log("order status updated", order.order_id);

        // Notify shop 
        io.to(`shop_${order.shop_id}`).emit(
            "orderStatusUpdated",
            order
        );

        // Notify customer
        io.to(`customer_${order.customer_id}`).emit(
            "orderStatusUpdated",
            order
        );

        // Notify customer when order is ready
        if (order.status === "ready") {
            io.to(`customer_${order.customer_id}`).emit(
                "orderReady",
                order
            );
        }

        // Refresh shop queue
        await updateShopQueue(io, order.shop_id);
    });
};

module.exports = { orderEmitter, setOrderEvent };
