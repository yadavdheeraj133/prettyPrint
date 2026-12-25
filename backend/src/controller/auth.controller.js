const bcrypt = require('bcrypt');
const userModel = require('../model/user.model');
const shopModel = require('../model/shop.model');
const priceListModel = require('../model/priceList.model');
const {withTransaction} = require('../utils/transaction');
const {isEmpty} = require('../utils/helpers');
const jwt = require('jsonwebtoken')
const crypto = require('crypto')
const { createRefreshToken, getHashedToken, revokeRefreshToken } = require('../model/refreshToken.model')
const passwordResetModel = require('../model/passwordReset.model')
const transporter = require('../config/email');


const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;
const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{8,72}$/;

const signup = async (req, res, next) => {
    try {
        const { name, email, password, role } = req.body;

        if (isEmpty(name) || isEmpty(email) || isEmpty(password)) {
            return res.status(400).json({
                success: false,
                message: 'name email and password are required'
            });
        }

        if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
            return res.status(400).json({
                success: false,
                message: 'name, email and password must be text'
            });
        }

        const cleanName = name.trim();
        const cleanEmail = email.trim().toLowerCase();

        if (cleanName === '' || cleanName.length > 100) {
            return res.status(400).json({
                success: false,
                message: 'name must be 1 to 100 characters'
            });
        }

        if (cleanEmail.length > 150 || !emailRegex.test(cleanEmail)) {
            return res.status(400).json({
                success: false,
                message: 'email is not valid'
            });
        }

        if (!passwordRegex.test(password)) {
            return res.status(400).json({
                success: false,
                message: 'password must be 8 to 72 characters, with an uppercase letter, a lowercase letter and a number'
            });
        }

        const requestedRole = typeof role === 'string' ? role.trim().toLowerCase() : '';
        const cleanRole = requestedRole === 'owner' ? 'owner' : 'customer';

        const hashPassword = await bcrypt.hash(password, 10);
        const user = cleanRole === 'owner'
            ? await withTransaction(async (client) => {
                const created = await userModel.createUser(
                    cleanName,
                    cleanEmail,
                    hashPassword,
                    cleanRole,
                    client
                );
                const shop = await shopModel.createOwnerShop(created.id, cleanName, client);
                await priceListModel.createPriceList(shop.id, 2, 8, 0.5, 6, client);
                return created;
            })
            : await userModel.createUser(cleanName, cleanEmail, hashPassword, cleanRole);

        return res.status(201).json({
            success: true,
            message: 'user signed up successfully',
            data: user
        });
    } catch (err) {
        next(err);
    }
};

const login = async (req, res, next) => {
    try {

        const { email, password } = req.body;

        if (isEmpty(password) || isEmpty(email)) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "password and email are required"
                })
        }

        if (typeof password !== "string" || typeof email !== "string") {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "password and email must be a string"
                })
        }

        const cleanEmail = email.trim().toLowerCase();

        const user = await userModel.findUserByEmail(cleanEmail)

        if (!user) {
            return res
                .status(401)
                .json({
                    success: false,
                    message: "invalid email or password"
                })
        }


        const comparePassword = await bcrypt.compare(password, user.password_hash)

        if (!comparePassword) {
            return res
                .status(401)
                .json({
                    success: false,
                    message: "invalid email or password"
                })
        }

        const accessToken = jwt.sign({ id: user.id, role: user.role }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '15m' })
        const refreshToken = jwt.sign({ id: user.id, role: user.role }, process.env.REFRESH_TOKEN_SECRET, { expiresIn: '7d' })
        const hashedRefreshToken = crypto.createHash('sha256').update(refreshToken).digest('hex')
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7);
        await createRefreshToken(user.id, hashedRefreshToken, expiresAt);


        res.cookie('accessToken', accessToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 15 * 60 * 1000
        });

        res.cookie('refreshToken', refreshToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        return res
            .status(200)
            .json({
                success: true,
                message: "user login successfully",
                data: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    role: user.role
                }
            })



    } catch (err) {
        next(err)
    }
}

const getMe = async (req, res, next) => {
    try {
        const user = await userModel.getUserById(req.user.id);

        if (!user) {
            return res.status(200).json({
                success: true,
                data: req.user
            });
        }

        return res.status(200).json({
            success: true,
            data: user
        });
    } catch (err) {
        next(err);
    }
};

const refreshAccessToken = async (req, res, next) => {
    try {
        // 1. Get old refresh token from cookie
        const { refreshToken } = req.cookies || {};

        if (!refreshToken) {
            return res.status(401).json({
                success: false,
                message: "refresh token is missing"
            });
        }

        // 2. Verify old refresh token
        let decoded;

        try {
            decoded = jwt.verify(
                refreshToken,
                process.env.REFRESH_TOKEN_SECRET
            );
        } catch (err) {
            return res.status(401).json({
                success: false,
                message: "invalid or expired refresh token"
            });
        }

        // 3. Hash old refresh token
        const oldHashedToken = crypto
            .createHash('sha256')
            .update(refreshToken)
            .digest('hex');

        // 4. Find old token in database
        const storedToken = await getHashedToken(oldHashedToken);

        if (!storedToken) {
            return res.status(401).json({
                success: false,
                message: "refresh token not found"
            });
        }

        // 5. Check whether old token is revoked
        if (storedToken.revoked_at) {
            return res.status(401).json({
                success: false,
                message: "refresh token has been revoked"
            });
        }

        // 6. Check expiry
        if (new Date(storedToken.expires_at) <= new Date()) {
            return res.status(401).json({
                success: false,
                message: "refresh token has expired"
            });
        }

        // 7. Check user ID consistency
        if (Number(storedToken.user_id) !== Number(decoded.id)) {
            return res.status(401).json({
                success: false,
                message: "invalid refresh token"
            });
        }

        // 8. Revoke old refresh token
        const revokedToken = await revokeRefreshToken(oldHashedToken);

        if (!revokedToken) {
            return res.status(401).json({
                success: false,
                message: "refresh token is no longer valid"
            });
        }

        // 9. Generate new refresh token
        const newRefreshToken = jwt.sign(
            {
                id: decoded.id,
                role: decoded.role
            },
            process.env.REFRESH_TOKEN_SECRET,
            {
                expiresIn: '7d',
                 jwtid: crypto.randomUUID()
            }
        );

        // 10. Hash new refresh token
        const newHashedToken = crypto
            .createHash('sha256')
            .update(newRefreshToken)
            .digest('hex');

        // 11. Calculate new expiry
        const newExpiresAt = new Date();
        newExpiresAt.setDate(newExpiresAt.getDate() + 7);

        // 12. Store new refresh token
        await createRefreshToken(
            decoded.id,
            newHashedToken,
            newExpiresAt
        );

        // 13. Generate new access token
        const newAccessToken = jwt.sign(
            {
                id: decoded.id,
                role: decoded.role
            },
            process.env.ACCESS_TOKEN_SECRET,
            {
                expiresIn: '15m'
            }
        );

        // 14. Update access token cookie
        res.cookie('accessToken', newAccessToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 15 * 60 * 1000
        });

        // 15. Update refresh token cookie
        res.cookie('refreshToken', newRefreshToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        return res.status(200).json({
            success: true,
            message: "tokens refreshed successfully"
        });

    } catch (err) {
        next(err);
    }
};

const logout = async (req, res, next) => {
    try {
        const { refreshToken } = req.cookies || {};

        // If refresh token exists, verify and revoke it
        if (refreshToken) {
            try {
                jwt.verify(
                    refreshToken,
                    process.env.REFRESH_TOKEN_SECRET
                );

                const hashedRefreshToken = crypto
                    .createHash('sha256')
                    .update(refreshToken)
                    .digest('hex');

                await revokeRefreshToken(hashedRefreshToken);

            } catch (err) {
                // Invalid or expired token:
                // Continue clearing browser cookies
            }
        }

        // Clear Access Token Cookie
        res.clearCookie('accessToken', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax'
        });

        // Clear Refresh Token Cookie
        res.clearCookie('refreshToken', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax'
        });

        return res.status(200).json({
            success: true,
            message: 'Logged out successfully'
        });

    } catch (err) {
        next(err);
    }
};

const forgotPassword = async (req, res, next) => {
    try {
        const { email } = req.body
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (isEmpty(email) || !emailRegex.test(email) ) {
            return res
            .status(400)
            .json({
                success:false,
                message: "email is invalid"
            })
        }

        const cleanEmail = email.trim().toLowerCase();
        const user = await userModel.findUserByEmail(cleanEmail)
        if (!user) {
            return res.status(200).json({
                success: true,
                message: "If an account with that email exists, a password reset link will be sent."
            });
        }
        const forgotToken = crypto.randomBytes(32).toString('hex');
        const hashedForgotToken = crypto.createHash("sha256").update(forgotToken).digest("hex")

        await passwordResetModel.invalidateUserTokens(user.id)
        const expireAt = new Date(Date.now() + 15 * 60 * 1000)


        const createReset = await passwordResetModel.createResetToken(user.id, hashedForgotToken, expireAt)
        
         // Create password reset link
        const resetLink = `${process.env.FRONTEND_URL}/reset-password?token=${forgotToken}`;

        // Send reset email
        const emailConfigured = Boolean(
            process.env.EMAIL_HOST &&
            process.env.EMAIL_USER &&
            process.env.EMAIL_PASS
        );

        const logDevResetLink = () => {
            if (process.env.NODE_ENV !== 'production') {
                console.log(`[dev] Password reset link for ${user.email}: ${resetLink}`);
            }
        };

        if (!emailConfigured) {
            logDevResetLink();
        } else {
            try {
                await transporter.sendMail({
                    from: process.env.EMAIL_USER,
                    to: user.email,
                    subject: 'Password Reset Request',

                    text: `You requested a password reset. Open this link to reset your password: ${resetLink}. This link expires in 15 minutes.`,

                    html: `
                        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
                            <h2>Password Reset Request</h2>

                            <p>We received a request to reset your password.</p>

                            <p>Click the button below to reset your password:</p>

                            <a
                                href="${resetLink}"
                                style="
                                    display: inline-block;
                                    padding: 12px 24px;
                                    background-color: #2563eb;
                                    color: white;
                                    text-decoration: none;
                                    border-radius: 6px;
                                "
                            >
                                Reset Password
                            </a>

                            <p>This link expires in 15 minutes.</p>

                            <p>If you did not request a password reset, you can ignore this email.</p>
                        </div>
                    `
                });
            } catch (err) {
                console.error('Password reset email failed:', err.message);
                if (process.env.NODE_ENV !== 'production') {
                    logDevResetLink();
                } else {
                    throw err;
                }
            }
        }


        return res.status(200).json({
            success: true,
            message: "If an account with that email exists, a password reset link will be sent."
        });
    } catch (err) {
        next(err)
    }
}

const resetPassword = async (req, res, next) => {
    try {
        const { token, newPassword } = req.body;

        // Validate input
        if (isEmpty(token) || isEmpty(newPassword)) {
            return res.status(400).json({
                success: false,
                message: 'Token and new password are required'
            });
        }

        // Validate password length
       if (typeof newPassword !== 'string' || !passwordRegex.test(newPassword)) {
    return res.status(400).json({
        success: false,
        message: 'Password must be 8 to 72 characters, with an uppercase letter, a lowercase letter and a number'
    });
}

        // Hash the received token
        const hashedToken = crypto
            .createHash('sha256')
            .update(token)
            .digest('hex');

        // Find reset token in database
        const resetToken = await passwordResetModel.getResetToken(hashedToken);

        if (!resetToken) {
            return res.status(400).json({
                success: false,
                message: 'Invalid or expired reset token'
            });
        }

        // Check whether token is already used
        if (resetToken.used_at) {
            return res.status(400).json({
                success: false,
                message: 'This reset token has already been used'
            });
        }

        // Check token expiration
        if (new Date(resetToken.expires_at) <= new Date()) {
            return res.status(400).json({
                success: false,
                message: 'Password reset token has expired'
            });
        }

        // Hash new password
        const hashedPassword = await bcrypt.hash(newPassword, 12);

        // Update user's password
        await userModel.updatePassword(
            resetToken.user_id,
            hashedPassword
        );

        // Mark reset token as used
        await passwordResetModel.markTokenAsUsed(hashedToken);

        return res.status(200).json({
            success: true,
            message: 'Password reset successfully'
        });

    } catch (err) {
        next(err);
    }
};

module.exports = { signup, login, getMe, logout, refreshAccessToken, forgotPassword, resetPassword};
