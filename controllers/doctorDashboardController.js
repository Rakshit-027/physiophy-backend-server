const Doctor = require('../models/Doctor');
const Appointment = require('../models/Booking');
const HomeVisitBooking = require('../models/HomeVisitBooking');
const OnlineBooking = require('../models/OnlineBooking');
const OfflineBooking = require('../models/OfflineBooking');
const Patient = require('../models/Patient');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function(req, file, cb) {
    const uploadDir = 'uploads/profile-pictures';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function(req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'doctor-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'), false);
    }
  }
}).single('profilePicture');

exports.getDoctorProfile = async (req, res) => {
  try {
    const doctor = await Doctor.findById(req.user.id)
      .select('-password -__v');
    
    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

    res.json({ success: true, doctor });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching doctor profile', error: error.message });
  }
};

// Combined Dashboard Endpoint - Fetches all doctor dashboard data in one request
exports.getDoctorDashboard = async (req, res) => {
  try {
    const doctor = await Doctor.findById(req.user.id)
      .select('-password -__v');
    
    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // Fetch referred patients
    const referredPatients = await Patient.find({ 
      referredBy: doctor._id 
    }).select('phoneNumber fullName');

    const referredPatientPhones = referredPatients.map(p => p.phoneNumber);

    // Count total referred patients
    const totalPatients = referredPatients.length;

    // Fetch all physiotherapist bookings for referred patients
    const [homeVisitBookings, onlineBookings, offlineBookings] = await Promise.all([
      HomeVisitBooking.find({
        patientPhone: { $in: referredPatientPhones },
        referredDoctorId: doctor._id
      }).sort({ bookingDate: 1 }),
      
      OnlineBooking.find({
        patientPhone: { $in: referredPatientPhones },
        referredDoctorId: doctor._id
      }).sort({ bookingDate: 1 }),
      
      OfflineBooking.find({
        patientPhone: { $in: referredPatientPhones },
        referredDoctorId: doctor._id
      }).sort({ bookingDate: 1 })
    ]);

    // Combine all bookings
    const allBookings = [
      ...homeVisitBookings.map(b => ({
        ...b.toObject(),
        bookingModel: 'HomeVisitBooking',
        serviceType: 'Home Visit'
      })),
      ...onlineBookings.map(b => ({
        ...b.toObject(),
        bookingModel: 'OnlineBooking',
        serviceType: 'Online Consultation'
      })),
      ...offlineBookings.map(b => ({
        ...b.toObject(),
        bookingModel: 'OfflineBooking',
        serviceType: 'Offline Appointment'
      }))
    ];

    // Filter today's appointments
    const todayAppointments = allBookings.filter(booking => {
      const bookingDate = new Date(booking.bookingDate);
      return bookingDate >= today && bookingDate < tomorrow &&
             booking.status !== 'cancelled' && booking.status !== 'rejected';
    }).length;

    // Get upcoming appointments (next 5)
    const upcomingAppointments = allBookings
      .filter(booking => {
        const bookingDate = new Date(booking.bookingDate);
        return bookingDate >= today &&
               booking.status !== 'cancelled' && 
               booking.status !== 'rejected' &&
               booking.status !== 'completed';
      })
      .sort((a, b) => new Date(a.bookingDate) - new Date(b.bookingDate))
      .slice(0, 5)
      .map(booking => ({
        _id: booking._id,
        patientName: booking.patientName,
        physioName: booking.physioName,
        date: new Date(booking.bookingDate).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        }),
        time: booking.timeSlot,
        serviceType: booking.serviceType,
        status: booking.status,
        bookingModel: booking.bookingModel
      }));

    res.json({
      success: true,
      doctor,
      stats: {
        totalPatients,
        todayAppointments
      },
      upcomingAppointments
    });
  } catch (error) {
    console.error('Error fetching doctor dashboard:', error);
    res.status(500).json({ message: 'Error fetching doctor dashboard', error: error.message });
  }
};

// Get all upcoming appointments for referred patients
exports.getReferredUpcomingAppointments = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ phoneNumber: req.user.phoneNumber });
    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Fetch all physiotherapist bookings for referred patients
    const [homeVisitBookings, onlineBookings, offlineBookings] = await Promise.all([
      HomeVisitBooking.find({
        referredDoctorId: doctor._id,
        bookingDate: { $gte: today },
        status: { $nin: ['cancelled', 'rejected', 'completed'] }
      }).sort({ bookingDate: 1 }),
      
      OnlineBooking.find({
        referredDoctorId: doctor._id,
        bookingDate: { $gte: today },
        status: { $nin: ['cancelled', 'rejected', 'completed'] }
      }).sort({ bookingDate: 1 }),
      
      OfflineBooking.find({
        referredDoctorId: doctor._id,
        bookingDate: { $gte: today },
        status: { $nin: ['cancelled', 'rejected', 'completed'] }
      }).sort({ bookingDate: 1 })
    ]);

    // Combine and format all bookings
    const allAppointments = [
      ...homeVisitBookings.map(b => ({
        _id: b._id,
        patientName: b.patientName,
        patientPhone: b.patientPhone,
        physioName: b.physioName,
        physioPhone: b.physioPhone,
        bookingDate: b.bookingDate,
        timeSlot: b.timeSlot,
        serviceType: 'Home Visit',
        bookingType: 'home_visit',
        status: b.status,
        estimatedAmount: b.estimatedAmount,
        paymentStatus: b.paymentStatus,
        problemDescription: b.problemDescription,
        address: b.patientAddress
      })),
      ...onlineBookings.map(b => ({
        _id: b._id,
        patientName: b.patientName,
        patientPhone: b.patientPhone,
        physioName: b.physioName,
        physioPhone: b.physioPhone,
        bookingDate: b.bookingDate,
        timeSlot: b.timeSlot,
        serviceType: 'Online Consultation',
        bookingType: 'online_consultation',
        status: b.status,
        estimatedAmount: b.estimatedAmount,
        paymentStatus: b.paymentStatus,
        problemDescription: b.problemDescription,
        consultationType: b.consultationType
      })),
      ...offlineBookings.map(b => ({
        _id: b._id,
        patientName: b.patientName,
        patientPhone: b.patientPhone,
        physioName: b.physioName,
        physioPhone: b.physioPhone,
        bookingDate: b.bookingDate,
        timeSlot: b.timeSlot,
        serviceType: 'Offline Appointment',
        bookingType: 'offline_appointment',
        status: b.status,
        estimatedAmount: b.estimatedAmount,
        paymentStatus: b.paymentStatus,
        problemDescription: b.problemDescription,
        clinicAddress: b.clinicAddress
      }))
    ];

    // Sort by date
    allAppointments.sort((a, b) => new Date(a.bookingDate) - new Date(b.bookingDate));

    res.json({
      success: true,
      appointments: allAppointments
    });
  } catch (error) {
    console.error('Error fetching referred upcoming appointments:', error);
    res.status(500).json({ message: 'Error fetching appointments', error: error.message });
  }
};

// Get all completed appointments with progress forms for referred patients
exports.getReferredCompletedAppointments = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ phoneNumber: req.user.phoneNumber });
    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

    // Fetch all completed physiotherapist bookings for referred patients
    const [homeVisitBookings, onlineBookings, offlineBookings] = await Promise.all([
      HomeVisitBooking.find({
        referredDoctorId: doctor._id,
        status: 'completed'
      }).sort({ bookingDate: -1 }),
      
      OnlineBooking.find({
        referredDoctorId: doctor._id,
        status: 'completed'
      }).sort({ bookingDate: -1 }),
      
      OfflineBooking.find({
        referredDoctorId: doctor._id,
        status: 'completed'
      }).sort({ bookingDate: -1 })
    ]);

    // Combine and format all bookings with progress forms
    const allCompletedAppointments = [
      ...homeVisitBookings.map(b => ({
        _id: b._id,
        patientName: b.patientName,
        patientPhone: b.patientPhone,
        physioName: b.physioName,
        physioPhone: b.physioPhone,
        bookingDate: b.bookingDate,
        timeSlot: b.timeSlot,
        serviceType: 'Home Visit',
        bookingType: 'home_visit',
        status: b.status,
        estimatedAmount: b.estimatedAmount,
        paymentStatus: b.paymentStatus,
        problemDescription: b.problemDescription,
        progressForm: b.progressForm,
        completedAt: b.progressForm?.completedAt || b.updatedAt
      })),
      ...onlineBookings.map(b => ({
        _id: b._id,
        patientName: b.patientName,
        patientPhone: b.patientPhone,
        physioName: b.physioName,
        physioPhone: b.physioPhone,
        bookingDate: b.bookingDate,
        timeSlot: b.timeSlot,
        serviceType: 'Online Consultation',
        bookingType: 'online_consultation',
        status: b.status,
        estimatedAmount: b.estimatedAmount,
        paymentStatus: b.paymentStatus,
        problemDescription: b.problemDescription,
        progressForm: b.progressForm,
        completedAt: b.progressForm?.completedAt || b.updatedAt
      })),
      ...offlineBookings.map(b => ({
        _id: b._id,
        patientName: b.patientName,
        patientPhone: b.patientPhone,
        physioName: b.physioName,
        physioPhone: b.physioPhone,
        bookingDate: b.bookingDate,
        timeSlot: b.timeSlot,
        serviceType: 'Offline Appointment',
        bookingType: 'offline_appointment',
        status: b.status,
        estimatedAmount: b.estimatedAmount,
        paymentStatus: b.paymentStatus,
        problemDescription: b.problemDescription,
        progressForm: b.progressForm,
        completedAt: b.progressForm?.completedAt || b.updatedAt
      }))
    ];

    // Sort by completed date (most recent first)
    allCompletedAppointments.sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));

    res.json({
      success: true,
      appointments: allCompletedAppointments
    });
  } catch (error) {
    console.error('Error fetching referred completed appointments:', error);
    res.status(500).json({ message: 'Error fetching completed appointments', error: error.message });
  }
};

exports.getDoctorStats = async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const [totalPatients, todayAppointments, totalEarnings, ratings] = await Promise.all([
      // Get total unique patients
      Appointment.distinct('patientPhone', { doctorPhone: req.user.phoneNumber }),
      
      // Get today's appointments
      Appointment.countDocuments({
        doctorPhone: req.user.phoneNumber,
        date: {
          $gte: today,
          $lt: tomorrow
        }
      }),
      
      // Calculate total earnings
      Appointment.aggregate([
        {
          $match: {
            doctorPhone: req.user.phoneNumber,
            status: 'completed',
            paymentStatus: 'paid'
          }
        },
        {
          $group: {
            _id: null,
            total: { $sum: '$amount' }
          }
        }
      ]),

      // Get average rating
      Appointment.aggregate([
        {
          $match: {
            doctorPhone: req.user.phoneNumber,
            rating: { $exists: true }
          }
        },
        {
          $group: {
            _id: null,
            averageRating: { $avg: '$rating' }
          }
        }
      ])
    ]);

    res.json({
      totalPatients: totalPatients.length,
      todayAppointments,
      totalEarnings: totalEarnings[0]?.total || 0,
      rating: ratings[0]?.averageRating || 0
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching doctor stats', error: error.message });
  }
};

exports.getUpcomingAppointments = async (req, res) => {
  try {
    const now = new Date();
    const appointments = await Appointment.find({
      doctorPhone: req.user.phoneNumber,
      date: { $gte: now },
      status: { $nin: ['cancelled', 'completed'] }
    })
    .sort({ date: 1, time: 1 })
    .populate('patient', 'fullName phoneNumber')
    .limit(10);

    const formattedAppointments = appointments.map(apt => ({
      _id: apt._id,
      patientName: apt.patient.fullName,
      patientPhone: apt.patient.phoneNumber,
      date: apt.date,
      time: apt.time,
      type: apt.type,
      status: apt.status
    }));

    res.json(formattedAppointments);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching upcoming appointments', error: error.message });
  }
};

exports.getTodayAppointments = async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const appointments = await Appointment.find({
      doctorPhone: req.user.phoneNumber,
      date: {
        $gte: today,
        $lt: tomorrow
      }
    })
    .sort({ time: 1 })
    .populate('patient', 'fullName phoneNumber');

    res.json(appointments);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching today\'s appointments', error: error.message });
  }
};

exports.getPatients = async (req, res) => {
  try {
    const patientPhones = await Appointment.distinct('patientPhone', {
      doctorPhone: req.user.phoneNumber
    });

    const patients = await Patient.find({
      phoneNumber: { $in: patientPhones }
    }).select('fullName phoneNumber email lastVisit');

    res.json(patients);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching patients', error: error.message });
  }
};

exports.getEarnings = async (req, res) => {
  try {
    const { period } = req.query; // 'daily', 'weekly', 'monthly', 'yearly'
    const now = new Date();
    let startDate;

    switch (period) {
      case 'daily':
        startDate = new Date(now.setHours(0, 0, 0, 0));
        break;
      case 'weekly':
        startDate = new Date(now.setDate(now.getDate() - 7));
        break;
      case 'monthly':
        startDate = new Date(now.setMonth(now.getMonth() - 1));
        break;
      case 'yearly':
        startDate = new Date(now.setFullYear(now.getFullYear() - 1));
        break;
      default:
        startDate = new Date(0); // all time
    }

    const earnings = await Appointment.aggregate([
      {
        $match: {
          doctorPhone: req.user.phoneNumber,
          status: 'completed',
          paymentStatus: 'paid',
          date: { $gte: startDate }
        }
      },
      {
        $group: {
          _id: period === 'daily' ? { $dateToString: { format: '%H', date: '$date' } } :
               period === 'weekly' ? { $dateToString: { format: '%Y-%m-%d', date: '$date' } } :
               period === 'monthly' ? { $dateToString: { format: '%Y-%m-%d', date: '$date' } } :
               period === 'yearly' ? { $dateToString: { format: '%Y-%m', date: '$date' } } :
               null,
          total: { $sum: '$amount' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.json(earnings);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching earnings', error: error.message });
  }
};

exports.getRatings = async (req, res) => {
  try {
    const ratings = await Appointment.aggregate([
      {
        $match: {
          doctorPhone: req.user.phoneNumber,
          rating: { $exists: true }
        }
      },
      {
        $group: {
          _id: '$rating',
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: -1 } }
    ]);

    const totalRatings = ratings.reduce((acc, curr) => acc + curr.count, 0);
    const averageRating = ratings.reduce((acc, curr) => acc + (curr._id * curr.count), 0) / totalRatings;

    res.json({
      ratings,
      totalRatings,
      averageRating
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching ratings', error: error.message });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const allowedUpdates = ['fullName', 'specialization', 'clinicName', 'email', 'qualifications', 'yearsOfExperience', 'hourlyRate'];
    const updates = Object.keys(req.body)
      .filter(key => allowedUpdates.includes(key))
      .reduce((obj, key) => {
        obj[key] = req.body[key];
        return obj;
      }, {});

    console.log('Updating doctor profile:', req.user.phoneNumber, updates);

    const doctor = await Doctor.findOneAndUpdate(
      { phoneNumber: req.user.phoneNumber },
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

    console.log('Doctor profile updated successfully');
    res.json({ success: true, doctor });
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(400).json({ message: 'Error updating profile', error: error.message });
  }
};

exports.updateProfilePicture = async (req, res) => {
  console.log('Profile picture upload request received');
  console.log('Request headers:', req.headers);
  console.log('Request body:', req.body);
  console.log('Request file:', req.file);

  upload(req, res, async (err) => {
    if (err) {
      console.error('Multer error:', err);
      return res.status(400).json({ message: 'Error uploading file', error: err.message });
    }

    try {
      if (!req.file) {
        console.log('No file uploaded');
        return res.status(400).json({ message: 'Please upload a file' });
      }

      console.log('File uploaded successfully:', req.file);

      const doctor = await Doctor.findOne({ phoneNumber: req.user.phoneNumber });
      if (!doctor) {
        console.log('Doctor not found:', req.user.phoneNumber);
        return res.status(404).json({ message: 'Doctor not found' });
      }
      
      // Delete old profile picture if it exists
      if (doctor.profilePicture) {
        const oldPath = path.join(__dirname, '..', doctor.profilePicture);
        console.log('Old profile picture path:', oldPath);
        if (fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
          console.log('Old profile picture deleted');
        }
      }

      // Update profile picture path
      doctor.profilePicture = req.file.path.replace(/\\/g, '/');
      console.log('New profile picture path:', doctor.profilePicture);
      await doctor.save();

      console.log('Profile picture updated successfully');
      res.json({
        success: true,
        profilePicture: doctor.profilePicture
      });
    } catch (error) {
      console.error('Error updating profile picture:', error);
      if (req.file) {
        fs.unlinkSync(req.file.path);
      }
      res.status(500).json({ message: 'Error updating profile picture', error: error.message });
    }
  });
};

exports.createAppointment = async (req, res) => {
  try {
    const { patientPhone, date, time, type, notes } = req.body;

    const appointment = new Appointment({
      doctorPhone: req.user.phoneNumber,
      patientPhone,
      date,
      time,
      type,
      notes,
      status: 'scheduled'
    });

    await appointment.save();
    
    // Populate patient details
    await appointment.populate('patient', 'fullName phoneNumber');

    res.status(201).json({ success: true, appointment });
  } catch (error) {
    res.status(400).json({ message: 'Error creating appointment', error: error.message });
  }
};

exports.updateAppointment = async (req, res) => {
  try {
    const allowedUpdates = ['date', 'time', 'type', 'notes', 'status'];
    const updates = Object.keys(req.body)
      .filter(key => allowedUpdates.includes(key))
      .reduce((obj, key) => {
        obj[key] = req.body[key];
        return obj;
      }, {});

    const appointment = await Appointment.findOneAndUpdate(
      {
        _id: req.params.id,
        doctorPhone: req.user.phoneNumber
      },
      { $set: updates },
      { new: true, runValidators: true }
    ).populate('patient', 'fullName phoneNumber');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    res.json({ success: true, appointment });
  } catch (error) {
    res.status(400).json({ message: 'Error updating appointment', error: error.message });
  }
};

exports.cancelAppointment = async (req, res) => {
  try {
    const appointment = await Appointment.findOneAndUpdate(
      {
        _id: req.params.id,
        doctorPhone: req.user.phoneNumber,
        status: { $nin: ['completed', 'cancelled'] }
      },
      { $set: { status: 'cancelled' } },
      { new: true }
    );

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found or cannot be cancelled' });
    }

    res.json({ success: true, message: 'Appointment cancelled successfully' });
  } catch (error) {
    res.status(400).json({ message: 'Error cancelling appointment', error: error.message });
  }
};

// Get Doctor Dashboard with referred appointments
exports.getDoctorDashboard = async (req, res) => {
  try {
    const phoneNumber = req.user?.phoneNumber || req.query.phoneNumber;
    
    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number required'
      });
    }
    
    console.log(`📊 Fetching dashboard for doctor: ${phoneNumber}`);
    
    // Find doctor
    const doctor = await Doctor.findOne({ phoneNumber });
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }
    
    // Find all patients referred by this doctor
    const referredPatients = await Patient.find({ referredBy: doctor._id });
    console.log(`👥 Found ${referredPatients.length} referred patients`);
    console.log(`   Patient phones:`, referredPatients.map(p => p.phoneNumber));
    
    const patientPhones = referredPatients.map(p => p.phoneNumber);
    
    // Fetch all three types of bookings for referred patients
    const homeVisitBookings = await HomeVisitBooking.find({
      $or: [
        { patientPhone: { $in: patientPhones } },
        { referredDoctorId: doctor._id }
      ]
    }).sort({ bookingDate: -1 });
    
    const offlineBookings = await OfflineBooking.find({
      $or: [
        { patientPhone: { $in: patientPhones } },
        { referredDoctorId: doctor._id }
      ]
    }).sort({ bookingDate: -1 });
    
    const onlineBookings = await OnlineBooking.find({
      $or: [
        { patientPhone: { $in: patientPhones } },
        { referredDoctorId: doctor._id }
      ]
    }).sort({ bookingDate: -1 });
    
    console.log(`📦 Bookings: ${homeVisitBookings.length} home, ${offlineBookings.length} offline, ${onlineBookings.length} online`);
    console.log(`📊 Online booking sample:`, onlineBookings.length > 0 ? {
      id: onlineBookings[0]._id,
      patientPhone: onlineBookings[0].patientPhone,
      referredDoctorId: onlineBookings[0].referredDoctorId,
      status: onlineBookings[0].status,
      hasProgressForm: !!onlineBookings[0].progressForm
    } : 'No online bookings');
    
    // Get upcoming appointments (not completed/cancelled)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    
    const upcomingAppointments = [
      ...homeVisitBookings.filter(b => {
        const bookDate = new Date(b.bookingDate);
        bookDate.setHours(0, 0, 0, 0);
        return bookDate >= today && !['completed', 'cancelled'].includes(b.status);
      }),
      ...offlineBookings.filter(b => {
        const bookDate = new Date(b.bookingDate);
        bookDate.setHours(0, 0, 0, 0);
        return bookDate >= today && !['completed', 'cancelled'].includes(b.status);
      }),
      ...onlineBookings.filter(b => {
        const bookDate = new Date(b.bookingDate);
        bookDate.setHours(0, 0, 0, 0);
        return bookDate >= today && !['completed', 'cancelled'].includes(b.status);
      })
    ].sort((a, b) => new Date(a.bookingDate || a.date) - new Date(b.bookingDate || b.date)).slice(0, 5);
    
    // Calculate today's appointments
    const todayAppointments = [
      ...homeVisitBookings.filter(b => {
        const bookDate = new Date(b.bookingDate);
        bookDate.setHours(0, 0, 0, 0);
        return bookDate >= today && bookDate < tomorrow;
      }),
      ...offlineBookings.filter(b => {
        const bookDate = new Date(b.bookingDate);
        bookDate.setHours(0, 0, 0, 0);
        return bookDate >= today && bookDate < tomorrow;
      }),
      ...onlineBookings.filter(b => {
        const bookDate = new Date(b.bookingDate);
        bookDate.setHours(0, 0, 0, 0);
        return bookDate >= today && bookDate < tomorrow;
      })
    ].length;
    
    // Get completed appointments with progress forms
    const completedAppointments = [
      ...homeVisitBookings.filter(b => b.status === 'completed' && b.progressForm),
      ...offlineBookings.filter(b => b.status === 'completed' && b.progressForm),
      ...onlineBookings.filter(b => b.status === 'completed' && b.progressForm)
    ].sort((a, b) => new Date(b.progressForm?.completedAt || 0) - new Date(a.progressForm?.completedAt || 0)).slice(0, 10);
    
    console.log(`✅ ${upcomingAppointments.length} upcoming, ${completedAppointments.length} completed with progress`);
    
    res.json({
      success: true,
      doctor: {
        _id: doctor._id,
        fullName: doctor.fullName,
        phoneNumber: doctor.phoneNumber,
        specialization: doctor.specialization,
        profilePicture: doctor.profilePicture,
        email: doctor.email,
        clinicName: doctor.clinicName,
        registrationNumber: doctor.registrationNumber,
        status: doctor.status
      },
      stats: {
        totalPatients: referredPatients.length,
        todayAppointments: todayAppointments
      },
      upcomingAppointments: upcomingAppointments.map(apt => ({
        _id: apt._id,
        patientName: apt.patientName,
        patientPhone: apt.patientPhone,
        date: apt.bookingDate || apt.date,
        time: apt.timeSlot || apt.time,
        type: apt.bookingType || 'home_visit',
        status: apt.status,
        physioName: apt.physioName
      })),
      completedAppointments: completedAppointments.map(apt => ({
        _id: apt._id,
        patientName: apt.patientName,
        patientPhone: apt.patientPhone,
        date: apt.bookingDate || apt.date,
        time: apt.timeSlot || apt.time,
        type: apt.bookingType || 'home_visit',
        physioName: apt.physioName,
        progressForm: apt.progressForm,
        completedAt: apt.progressForm?.completedAt
      }))
    });
  } catch (error) {
    console.error('Error fetching doctor dashboard:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching dashboard',
      error: error.message
    });
  }
};