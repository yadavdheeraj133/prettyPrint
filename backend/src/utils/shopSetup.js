const hasText = (value) =>
    typeof value === 'string' ? value.trim().length > 0 : value !== null && value !== undefined && String(value).trim().length > 0;

const hasCoordinates = (shop) => {
    if (!hasText(shop.latitude) || !hasText(shop.longitude)) return false;
    const lat = Number(shop.latitude);
    const lng = Number(shop.longitude);
    return (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
    );
};

const isPaymentReady = (shop) =>
    Boolean(
        (typeof shop.upi_id === 'string' && shop.upi_id.trim().length > 0) ||
        (typeof shop.qr_image === 'string' && shop.qr_image.trim().length > 0)
    );

const directionsUrlFor = (shop) => {
    if (hasCoordinates(shop)) {
        return `https://www.google.com/maps/dir/?api=1&destination=${Number(shop.latitude)},${Number(shop.longitude)}`;
    }

    const address = typeof shop.address === 'string' ? shop.address.trim() : '';
    if (!address) return null;

    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
};

const distanceKmBetween = (from, to) => {
    if (!hasCoordinates(from) || !hasCoordinates(to)) return null;

    const lat1 = Number(from.latitude);
    const lng1 = Number(from.longitude);
    const lat2 = Number(to.latitude);
    const lng2 = Number(to.longitude);
    const rad = (value) => (value * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return Math.round(km * 100) / 100;
};

const computeShopSetup = (shop, priceList) => {
    const checklist = {
        address: hasText(shop.address),
        location: hasCoordinates(shop),
        prices: Boolean(priceList),
        payment: isPaymentReady(shop)
    };

    const missing = Object.entries(checklist)
        .filter(([, done]) => !done)
        .map(([key]) => key);

    return {
        ...checklist,
        complete: missing.length === 0,
        missing
    };
};

const toPublicShop = (shop, viewer = null) => {
    const { owner_id, upi_id, qr_image, ...safe } = shop;
    let distance = shop.distance_km;

    if ((distance === undefined || distance === null) && viewer) {
        distance = distanceKmBetween(shop, viewer);
    }

    const result = {
        ...safe,
        directions_url: directionsUrlFor(shop),
        payment_ready: isPaymentReady(shop)
    };

    if (distance !== undefined && distance !== null && Number.isFinite(Number(distance))) {
        result.distance_km = Number(distance);
    } else {
        delete result.distance_km;
    }

    return result;
};

module.exports = {
    hasText,
    hasCoordinates,
    isPaymentReady,
    directionsUrlFor,
    distanceKmBetween,
    computeShopSetup,
    toPublicShop
};
