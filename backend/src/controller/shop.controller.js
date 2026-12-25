const shopModel = require('../model/shop.model')
const priceListModel = require('../model/priceList.model')
const {isEmpty} = require('../utils/helpers')
const {computeShopSetup, toPublicShop} = require('../utils/shopSetup')
const {deleteQrFile, streamQrFile} = require('../utils/paymentQr')

const UPI_PATTERN = /^[a-z0-9._-]{2,256}@[a-z]{2,64}$/
const UPI_DUPLICATE_MESSAGE = 'This UPI ID is already used by another shop'

const parseCoordinate = (value, min, max, label) => {
    if (value === null || value === undefined || value === '') {
        return { value: null };
    }

    if (typeof value === 'boolean' || (typeof value !== 'number' && typeof value !== 'string')) {
        return { error: `${label} must be a number` };
    }

    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max) {
        return { error: `${label} must be between ${min} and ${max}` };
    }

    return { value: number };
}

const myShopResponse = (shop, priceList) => {
    const { owner_id, ...rest } = shop;
    const setup = computeShopSetup(shop, priceList);

    return {
        ...rest,
        qr_url: shop.qr_image ? '/api/shops/mine/payment/qr' : null,
        payment_ready: setup.payment,
        setup,
        price_list: priceList || null
    };
}

 const createShop = async (req, res, next) => {
    try {
        const { name, address, latitude, longitude } = req.body;

        const owner_id = req.user.id;

        if (
            isEmpty(name) ||
            isEmpty(address) ||
            isEmpty(latitude) ||
            isEmpty(longitude)
        ) {
            return res.status(400).json({
                success: false,
                message: 'all fields are required'
            });
        }

        if (isNaN(latitude) || isNaN(longitude)) {
            return res.status(400).json({
                success: false,
                message: 'latitude and longitude must be numbers'
            });
        }

        const newShop = await shopModel.createShop(
            owner_id,
            name,
            address,
            latitude,
            longitude
        );

        return res.status(201).json({
            success: true,
            message: 'new shop created successfully',
            data: toPublicShop(newShop)
        });

    } catch (err) {
        next(err);
    }
};

const listShops = async (req,res,next) => {
 try {
    const { lat, lng } = req.query || {}
    const parsedLat = parseCoordinate(lat, -90, 90, 'lat')
    const parsedLng = parseCoordinate(lng, -180, 180, 'lng')

    if (parsedLat.error || parsedLng.error) {
        return res.status(400).json({
            success: false,
            message: parsedLat.error || parsedLng.error
        })
    }

    if ((parsedLat.value === null) !== (parsedLng.value === null)) {
        return res.status(400).json({
            success: false,
            message: 'lat and lng are required together'
        })
    }

    const viewer = parsedLat.value === null
        ? null
        : { latitude: parsedLat.value, longitude: parsedLng.value }
    const shops = await shopModel.getAllShops()
    return res
    .status(200)
    .json({
    success: true,
    message : 'ok',
    data : shops.map((shop) => toPublicShop(shop, viewer))
})
   
 } catch (err) {
   next(err);  
 }}

 const getNearbyShops = async (req, res, next) => {
    try {
        const { lat, lng } = req.query;
        const radius = isEmpty(req.query.radius) ? 5 : req.query.radius;

        if (isEmpty(lat) || isEmpty(lng)) {
            return res.status(400).json({
                success: false,
                message: 'lat and lng are required'
            });
        }

        if (isNaN(lat) || isNaN(lng) || isNaN(radius)) {
            return res.status(400).json({
                success: false,
                message: 'lat, lng and radius must be numbers'
            });
        }

        if (Number(lat) < -90 || Number(lat) > 90 || Number(lng) < -180 || Number(lng) > 180) {
            return res.status(400).json({
                success: false,
                message: 'lat must be -90 to 90 and lng must be -180 to 180'
            });
        }

        if (Number(radius) <= 0) {
            return res.status(400).json({
                success: false,
                message: 'radius must be greater than 0'
            });
        }

        const shops = await shopModel.getNearbyShops(Number(lat), Number(lng), Number(radius));
        return res.status(200).json({
            success: true,
            data: shops.map((shop) => toPublicShop(shop))
        });
    } catch (err) {
        next(err);
    }
};

const getMyShop = async (req, res, next) => {
    try {
        const shop = await shopModel.getShopByOwnerId(req.user.id);

        if (!shop) {
            return res.status(404).json({
                success: false,
                message: 'no shop is linked to this owner account'
            });
        }

        const priceList = await priceListModel.getPriceListByShop(shop.id);

        return res.status(200).json({
            success: true,
            data: myShopResponse(shop, priceList)
        });
    } catch (err) {
        next(err);
    }
};

const updateMyShop = async (req, res, next) => {
    try {
        const body = req.body || {};
        const allowedKeys = ['name', 'address', 'latitude', 'longitude', 'is_open'];
        const providedKeys = allowedKeys.filter((key) => body[key] !== undefined);

        if (providedKeys.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'provide at least one field to update'
            });
        }

        const currentShop = await shopModel.getShopByOwnerId(req.user.id);

        if (!currentShop) {
            return res.status(404).json({
                success: false,
                message: 'no shop is linked to this owner account'
            });
        }

        const nextShop = {
            name: currentShop.name,
            address: currentShop.address ?? '',
            latitude: currentShop.latitude,
            longitude: currentShop.longitude,
            is_open: currentShop.is_open
        };

        if (body.name !== undefined) {
            if (typeof body.name !== 'string') {
                return res.status(400).json({
                    success: false,
                    message: 'name must be text'
                });
            }
            const cleanName = body.name.trim();
            if (cleanName.length < 1 || cleanName.length > 120) {
                return res.status(400).json({
                    success: false,
                    message: 'name must be 1 to 120 characters'
                });
            }
            nextShop.name = cleanName;
        }

        if (body.address !== undefined) {
            if (typeof body.address !== 'string') {
                return res.status(400).json({
                    success: false,
                    message: 'address must be text'
                });
            }
            const cleanAddress = body.address.trim();
            if (cleanAddress.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: 'address must be 500 characters or fewer'
                });
            }
            nextShop.address = cleanAddress;
        }

        if (body.latitude !== undefined) {
            const parsed = parseCoordinate(body.latitude, -90, 90, 'latitude');
            if (parsed.error) {
                return res.status(400).json({ success: false, message: parsed.error });
            }
            nextShop.latitude = parsed.value;
        }

        if (body.longitude !== undefined) {
            const parsed = parseCoordinate(body.longitude, -180, 180, 'longitude');
            if (parsed.error) {
                return res.status(400).json({ success: false, message: parsed.error });
            }
            nextShop.longitude = parsed.value;
        }

        if (body.is_open !== undefined) {
            if (typeof body.is_open !== 'boolean') {
                return res.status(400).json({
                    success: false,
                    message: 'is_open must be true or false'
                });
            }
            nextShop.is_open = body.is_open;
        }

        const priceList = await priceListModel.getPriceListByShop(currentShop.id);
        const setup = computeShopSetup({ ...currentShop, ...nextShop }, priceList);

        if (nextShop.is_open && !setup.complete) {
            return res.status(400).json({
                success: false,
                message: `complete shop setup before opening: ${setup.missing.join(', ')}`
            });
        }

        const updatedShop = await shopModel.updateShop(currentShop.id, nextShop);

        return res.status(200).json({
            success: true,
            message: 'shop updated successfully',
            data: myShopResponse(updatedShop, priceList)
        });
    } catch (err) {
        next(err);
    }
};

const updateMyShopPayment = async (req, res, next) => {
    const uploadedFile = req.file;

    const reject = async (status, message) => {
        if (uploadedFile) {
            await deleteQrFile(uploadedFile.filename).catch(() => {});
        }
        return res.status(status).json({
            success: false,
            message
        });
    };

    let currentShop;
    let paymentSaved = false;

    try {
        currentShop = await shopModel.getShopByOwnerId(req.user.id);

        if (!currentShop) {
            return reject(404, 'no shop is linked to this owner account');
        }

        const body = req.body || {};
        const hasUpi = body.upi_id !== undefined;
        const hasQr = Boolean(uploadedFile);

        if (!hasUpi && !hasQr) {
            return reject(400, 'provide a UPI ID or QR image to update');
        }

        let nextUpi = currentShop.upi_id ?? null;

        if (hasUpi) {
            if (typeof body.upi_id !== 'string') {
                return reject(400, 'UPI ID must be text');
            }

            const cleanUpi = body.upi_id.trim().toLowerCase();
            if (cleanUpi === '') {
                nextUpi = null;
            } else {
                if (!UPI_PATTERN.test(cleanUpi)) {
                    return reject(400, 'UPI ID must look like name@bank');
                }
                const existingShop = await shopModel.getShopByUpiId(cleanUpi, currentShop.id);
                if (existingShop) {
                    return reject(409, UPI_DUPLICATE_MESSAGE);
                }
                nextUpi = cleanUpi;
            }
        }

        const nextQr = hasQr ? uploadedFile.filename : (currentShop.qr_image ?? null);

        if (!nextUpi && !nextQr) {
            return reject(400, 'add a UPI ID or QR code before saving payment setup');
        }

        const updatedShop = await shopModel.updateShopPayment(
            currentShop.id,
            nextUpi,
            nextQr
        );
        paymentSaved = true;

        if (
            hasQr &&
            currentShop.qr_image &&
            currentShop.qr_image !== uploadedFile.filename
        ) {
            try {
                await deleteQrFile(currentShop.qr_image);
            } catch (err) {
                console.error('Could not delete old QR image:', err);
            }
        }

        const priceList = await priceListModel.getPriceListByShop(currentShop.id);

        return res.status(200).json({
            success: true,
            message: 'payment setup updated successfully',
            data: myShopResponse(updatedShop, priceList)
        });
    } catch (err) {
        if (err.code === '23505' && err.constraint === 'shops_upi_id_lower_unique') {
            return reject(409, UPI_DUPLICATE_MESSAGE);
        }
        if (uploadedFile && !paymentSaved) {
            await deleteQrFile(uploadedFile.filename).catch(() => {});
        }
        next(err);
    }
};

const getMyShopQr = async (req, res, next) => {
    try {
        const shop = await shopModel.getShopByOwnerId(req.user.id);

        if (!shop) {
            return res.status(404).json({
                success: false,
                message: 'no shop is linked to this owner account'
            });
        }

        if (!shop.qr_image) {
            return res.status(404).json({
                success: false,
                message: 'no QR code uploaded'
            });
        }

        return streamQrFile(shop.qr_image, res, next);
    } catch (err) {
        next(err);
    }
};

const getBlockedCustomers = async (req, res, next) => {
    try {
        const shop = await shopModel.getShopByOwnerId(req.user.id);

        if (!shop) {
            return res.status(404).json({
                success: false,
                message: 'no shop is linked to this owner account'
            });
        }

        const customers = await shopModel.getBlockedCustomers(shop.id);

        return res.status(200).json({
            success: true,
            data: customers
        });
    } catch (err) {
        next(err);
    }
};

const blockShopCustomer = async (req, res, next) => {
    try {
        const customerId = Number(req.body?.customer_id);

        if (!Number.isInteger(customerId) || customerId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'customer_id must be a whole number'
            });
        }

        const shop = await shopModel.getShopByOwnerId(req.user.id);

        if (!shop) {
            return res.status(404).json({
                success: false,
                message: 'no shop is linked to this owner account'
            });
        }

        const blocked = await shopModel.blockCustomer(shop.id, customerId);

        return res.status(201).json({
            success: true,
            message: 'customer blocked',
            data: blocked || { shop_id: shop.id, customer_id: customerId }
        });
    } catch (err) {
        next(err);
    }
};

const unblockShopCustomer = async (req, res, next) => {
    try {
        const customerId = Number(req.params.customerId);

        if (!Number.isInteger(customerId) || customerId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'customer_id must be a whole number'
            });
        }

        const shop = await shopModel.getShopByOwnerId(req.user.id);

        if (!shop) {
            return res.status(404).json({
                success: false,
                message: 'no shop is linked to this owner account'
            });
        }

        await shopModel.unblockCustomer(shop.id, customerId);

        return res.status(200).json({
            success: true,
            message: 'customer unblocked'
        });
    } catch (err) {
        next(err);
    }
};

module.exports = {createShop, listShops, getNearbyShops, getMyShop, updateMyShop, updateMyShopPayment, getMyShopQr, getBlockedCustomers, blockShopCustomer, unblockShopCustomer}
