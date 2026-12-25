const {
    directionsUrlFor,
    toPublicShop
} = require('../utils/shopSetup');

describe('shop location helpers', () => {
    const shop = (overrides = {}) => ({
        id: 10,
        owner_id: 1,
        name: 'Shop A',
        address: '12 Main Street & 2nd Floor',
        latitude: 12.9716,
        longitude: 77.5946,
        is_open: true,
        upi_id: 'secret@upi',
        qr_image: 'secret-qr.png',
        ...overrides
    });

    test('directions link uses coordinates when available', () => {
        expect(
            directionsUrlFor({ latitude: 12.9716, longitude: 77.5946, address: 'Ignored address' })
        ).toBe('https://www.google.com/maps/dir/?api=1&destination=12.9716,77.5946');
    });

    test('directions link falls back to the encoded address without coordinates', () => {
        expect(
            directionsUrlFor({
                latitude: null,
                longitude: null,
                address: '12 Main Street & 2nd Floor'
            })
        ).toBe(
            'https://www.google.com/maps/search/?api=1&query=12%20Main%20Street%20%26%202nd%20Floor'
        );
        expect(
            directionsUrlFor({ latitude: 12.9716, longitude: null, address: 'Only address' })
        ).toBe('https://www.google.com/maps/search/?api=1&query=Only%20address');
    });

    test('public shop keeps location fields and strips private payment fields', () => {
        const result = toPublicShop(shop());

        expect(result.address).toBe('12 Main Street & 2nd Floor');
        expect(result.latitude).toBe(12.9716);
        expect(result.longitude).toBe(77.5946);
        expect(result.directions_url).toBe(
            'https://www.google.com/maps/dir/?api=1&destination=12.9716,77.5946'
        );
        expect(result.owner_id).toBeUndefined();
        expect(result.upi_id).toBeUndefined();
        expect(result.qr_image).toBeUndefined();
    });
});
