const notFound = (req, res) => {
    return res.status(404).json({
        success: false,
        message: 'Route not found'
    });
};

const errorHandler = (err, req, res, next) => {
    console.error(err);

    // foreign key not found (example: wrong owner_id or shop_id)
    if (err.code === '23503') {
        return res.status(400).json({
            success: false,
            message: 'related record not found'
        });
    }

    // unique rule broken (example: price list already exists for this shop)
   if (err.code === '23505') {
    const message = err.constraint === 'users_email_key'
        ? 'email already registered'
        : 'record already exists';

    return res.status(409).json({
        success: false,
        message
    });
}
    //multer error code 
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
            success: false,
            message: err.field === 'qr'
                ? 'QR image must be under 2 MB'
                : 'file size must be under 10 MB'
        });
    }
    
    // check rule failed (example: latitude 500)
    if (err.code === '23514') {
        return res.status(400).json({
            success: false,
            message: 'invalid input'
        });
    }

    const status = err.status || 500;
    return res.status(status).json({
        success: false,
        message: status === 500 ? 'something went wrong' : err.message
    });
};

module.exports = { notFound, errorHandler };