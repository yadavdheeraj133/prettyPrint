const priceListModel = require("../model/priceList.model")
const ownershipModel = require('../model/ownershipCheck.model');
const { getCache, setCache, deleteCache } = require('../utils/cache')
const { isEmpty } = require('../utils/helpers')

const createPriceList = async (req, res, next) => {
    try {

        const { shop_id, bw_per_page, color_per_page, double_side_extra, a3_per_page } = req.body

        if (isEmpty(shop_id) || isEmpty(bw_per_page) || isEmpty(color_per_page) || isEmpty(double_side_extra) || isEmpty(a3_per_page)) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: 'all field is required'
                })
        }

        if (isNaN(bw_per_page) || isNaN(color_per_page) || isNaN(double_side_extra) || isNaN(a3_per_page) || isNaN(shop_id)) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: 'all price must be a number'
                })
        }

        if (Number(bw_per_page) <= 0 || Number(color_per_page) <= 0 || Number(a3_per_page) <= 0) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: 'bw,color, a3 must be greater than 0'
                })
        }

        if (Number(double_side_extra) < 0) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: 'double side extra cannot be negative'
                })
        }

        const isOwner = await ownershipModel.isShopOwner(
            Number(shop_id),
            req.user.id
        );

        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to create a price list for this shop'
            });
        }

        const list = await priceListModel.createPriceList(shop_id, bw_per_page, color_per_page, double_side_extra, a3_per_page)
        return res
            .status(201)
            .json({
                success: true,
                message: "price list created successfully",
                data: list
            })

    } catch (err) {
        next(err)
    }
}

const getPriceList = async (req, res, next) => {
    try {
        const { shopId } = req.params

        if (!Number.isInteger(Number(shopId))) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "id should be a whole number",
                })

        }

        const cachekey = `shop:${shopId}:pricelist`;
        const getCachedData = await getCache(cachekey)

        if (getCachedData !== null) {
                console.log("CACHE HIT - Data from Redis");
            return res
                .status(200)
                .json({
                    success: true,
                    data: getCachedData
                })
        }

        console.log("CACHE MISS - Data from PostgreSQL");

        const priceList = await priceListModel.getPriceListByShop(shopId)

        if (priceList === undefined) {
            return res
                .status(404)
                .json({
                    success: false,
                    message: "price list is not found",
                })
        }

        await setCache(cachekey, priceList, 300)

        return res
            .status(200)
            .json({
                success: true,
                data: priceList
            })

    } catch (err) {
        next(err)
    }
}

const updatePriceList = async (req, res, next) => {
    try {
        const { shopId } = req.params
        const { bw_per_page, color_per_page, double_side_extra, a3_per_page } = req.body

        if (!Number.isInteger(Number(shopId))) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "ID should be a whole number"
                })
        }

        if (isEmpty(bw_per_page) || isEmpty(color_per_page) || isEmpty(double_side_extra) || isEmpty(a3_per_page)) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "all prices are required"
                })
        }

        if (isNaN(bw_per_page) || isNaN(color_per_page) || isNaN(double_side_extra) || isNaN(a3_per_page)) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: 'all price must be a number'
                })
        }

        if (Number(bw_per_page) <= 0 || Number(color_per_page) <= 0 || Number(a3_per_page) <= 0) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: 'bw,color, a3 must be greater than 0'
                })
        }

        if (Number(double_side_extra) < 0) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: 'double side extra cannot be negative'
                })
        }

        const currentPriceList = await priceListModel.getPriceListByShop(shopId)

        if (!currentPriceList) {
            return res
                .status(404)
                .json({
                    success: false,
                    message: 'price list does not exist'
                })
        }

        const isOwner = await ownershipModel.isShopOwner(
            Number(shopId),
            req.user.id
        );

        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to update this price list'
            });
        }

        if (currentPriceList.is_locked) {
            return res
                .status(403)
                .json({
                    success: false,
                    message: 'price list is locked and cannot be changed'
                })
        }

        const updatedPriceList = await priceListModel.updatePriceList(bw_per_page, color_per_page, double_side_extra, a3_per_page, shopId)

        const cacheKey = `shop:${shopId}:pricelist`;
        await deleteCache(cacheKey);

        return res
            .status(200)
            .json({
                success: true,
                message: 'price list updated successfully',
                data: updatedPriceList
            })

    } catch (err) {
        next(err)
    }



}

const lockPriceList = async (req, res, next) => {
    try {
        const { shopId } = req.params
        if (!Number.isInteger(Number(shopId))) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "ID should be a whole number"
                })
        }

        const currentPriceList = await priceListModel.getPriceListByShop(shopId)
        if (!currentPriceList) {
            return res
                .status(404)
                .json({
                    success: false,
                    message: 'price list does not exist'
                })
        }

        const isOwner = await ownershipModel.isShopOwner(
            Number(shopId),
            req.user.id
        );

        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to lock this price list'
            });
        }

        if (currentPriceList.is_locked) {
            return res
                .status(409)
                .json({
                    success: false,
                    message: 'price list is already locked'
                })
        }

        const lockedPriceList = await priceListModel.lockPriceList(shopId)
        await deleteCache(`shop:${shopId}:pricelist`);
        return res
            .status(200)
            .json({
                success: true,
                message: 'price locked successfully',
                data: lockedPriceList
            })


    } catch (err) {
        next(err)
    }
}

module.exports = { createPriceList, getPriceList, updatePriceList, lockPriceList }