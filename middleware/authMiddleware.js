const jwt = require('jsonwebtoken');
const Doctor = require('../models/Doctor');
const Admin = require('../models/Admin');

const protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      console.log('🔐 Token decoded:', { id: decoded.id, email: decoded.email, phoneNumber: decoded.phoneNumber, role: decoded.role });

      // Get user from the token
      req.user = decoded;

      // If token already has a role, trust it (admin tokens have role='admin')
      if (decoded.role) {
        console.log('✅ Using role from token payload:', decoded.role);
        next();
        return;
      }

      // Check if user exists in database (for doctor/patient tokens)
      let user = null;
      
      if (decoded.phoneNumber) {
        user = await Doctor.findOne({ phoneNumber: decoded.phoneNumber });
        if (user) {
          req.user.role = user.role || 'user';
          console.log('✅ Found doctor user:', { phone: decoded.phoneNumber, role: user.role });
          next();
          return;
        }
      }

      // If email provided, check admin collection
      if (decoded.email) {
        user = await Admin.findOne({ email: decoded.email });
        if (user) {
          req.user.role = 'admin';
          console.log('✅ Found admin user:', { email: decoded.email });
          next();
          return;
        }
      }

      // If we get here, token is valid but user not found
      console.log('⚠️  Warning: Valid token but user not found in DB. Proceeding anyway.');
      next();

    } catch (error) {
      console.error('❌ Auth error:', error.message);
      res.status(401).json({ message: 'Not authorized, token failed', error: error.message });
      return;
    }
  } else if (!token) {
    console.log('❌ No token provided');
    res.status(401).json({ message: 'Not authorized, no token' });
    return;
  }
};

const checkRole = (role) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Not authorized' });
    }

    if (req.user.role !== role) {
      return res.status(403).json({ 
        message: `Access denied. ${role} access required.` 
      });
    }

    next();
  };
};

module.exports = { 
  protect,
  checkRole
};
