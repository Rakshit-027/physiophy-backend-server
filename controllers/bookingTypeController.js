const HomeVisitBooking = require('../models/HomeVisitBooking');
const OfflineBooking = require('../models/OfflineBooking');
const OnlineBooking = require('../models/OnlineBooking');
const Physiotherapist = require('../models/Physiotherapist');

// Helper function to parse date string (yyyy-MM-dd) to local midnight
const parseBookingDate = (dateString) => {
  // Parse "yyyy-MM-dd" format
  const [year, month, day] = dateString.split('-');
  const date = new Date(year, parseInt(month) - 1, parseInt(day), 0, 0, 0, 0);
  console.log(`📅 Parsing booking date: "${dateString}" -> ${date.toISOString()} (local: ${date.toDateString()})`);
  return date;
};

// Create Home Visit Booking
exports.createHomeVisitBooking = async (req, res) => {
  try {
    const {
      phoneNumber,
      physioId,
      physioName,
      bookingDate,
      timeSlot,
      patientAddress,
      patientPincode,
      location,
      problemDescription,
      estimatedAmount,
      patientName,
      paymentMethod,
      // Package fields
      packageType,
      numberOfSessions,
      packagePrice,
      sessionFee,
      totalAmount,
    } = req.body;

    // Validate required fields
    if (!phoneNumber || !physioId || !bookingDate || !timeSlot || !patientAddress) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields',
      });
    }

    // Verify physiotherapist exists
    const physio = await Physiotherapist.findById(physioId);
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Fetch patient to get referring doctor information
    const Patient = require('../models/Patient');
    const Doctor = require('../models/Doctor');
    
    let referredDoctorId = null;
    let referredDoctorPhone = null;
    let referredDoctorName = null;
    
    const patient = await Patient.findOne({ phoneNumber });
    if (patient && patient.referredBy) {
      referredDoctorId = patient.referredBy;
      referredDoctorPhone = patient.referredDoctorPhone;
      referredDoctorName = patient.referredDoctorName;
      
      // If we have doctor ID but missing name/phone, fetch doctor details
      if (!referredDoctorPhone || !referredDoctorName) {
        const doctor = await Doctor.findById(patient.referredBy);
        if (doctor) {
          referredDoctorPhone = doctor.phoneNumber;
          referredDoctorName = doctor.fullName;
        }
      }
    }

    // Determine if this is a package booking or single session
    const isPackageBooking = packageType && packageType !== 'perConsultation';
    const isIndividualBooking = !packageType || packageType === 'perConsultation';
    
    // Import TherapyPackage model for package validation and creation
    const TherapyPackage = require('../models/TherapyPackage');
    
    // Deactivate any expired packages before validation
    await TherapyPackage.deactivateExpiredPackages();
    
    // Check for active therapy package if booking individual appointment
    if (isIndividualBooking) {
      console.log('🔍 Checking for active therapy packages for patient:', phoneNumber);
      const activePackage = await TherapyPackage.hasActivePackage(phoneNumber);

      if (activePackage) {
        const endDateFormatted = activePackage.endDate.toISOString().split('T')[0];
        console.error(`❌ Booking rejected: Patient ${phoneNumber} has active ${activePackage.packageType} package until ${endDateFormatted}`);
        return res.status(400).json({
          success: false,
          message: `You already have an active ${activePackage.packageType} therapy package until ${endDateFormatted}. You cannot book individual appointments during this period.`
        });
      }
      console.log('✅ No active therapy package found - proceeding with individual booking');
    }
    
    // IMPORTANT: For package bookings, check if a pending/confirmed parent booking already exists
    if (isPackageBooking) {
      const existingPackageBooking = await HomeVisitBooking.findOne({
        patientPhone: phoneNumber,
        physioId: physioId,
        packageType: packageType,
        parentPackageBookingId: null, // Only look for parent bookings
        status: { $in: ['pending', 'confirmed'] }
      });
      
      if (existingPackageBooking) {
        console.log('⚠️ Package booking already exists for this patient/physio/package combination');
        return res.status(400).json({
          success: false,
          message: 'A booking for this package already exists. Please wait for physio to accept or contact support.',
          existingBooking: existingPackageBooking
        });
      }
    }
    
    // Calculate final amount based on booking type
    let finalSessionFee = sessionFee || physio.homeVisitFee || 500;
    let finalTotalAmount;
    
    if (isPackageBooking && totalAmount) {
      // Use package pricing if provided
      finalTotalAmount = totalAmount;
      console.log(`📦 Package booking: ${packageType} for ${numberOfSessions} sessions = ₹${finalTotalAmount}`);
    } else {
      // Use per-consultation pricing
      finalTotalAmount = totalAmount || estimatedAmount || finalSessionFee;
      console.log(`💰 Single session: ₹${finalSessionFee} = ₹${finalTotalAmount}`);
    }

    const homeVisitBooking = new HomeVisitBooking({
      patientPhone: phoneNumber,
      patientName,
      physioId,
      physioPhone: physio.phoneNumber, // Add physiotherapist's phone number
      physioName: physio.fullName || physioName,
      referredDoctorId,
      referredDoctorPhone,
      referredDoctorName,
      bookingDate: parseBookingDate(bookingDate), // Use helper to parse date correctly
      timeSlot,
      patientAddress,
      patientPincode,
      location,
      problemDescription,
      packageType: packageType || 'perConsultation',
      numberOfSessions: numberOfSessions || 1,
      estimatedAmount: finalTotalAmount,
      sessionFee: finalSessionFee,
      paymentMethod: paymentMethod || 'cash',
    });

    homeVisitBooking.totalAmount = finalTotalAmount;

    const savedBooking = await homeVisitBooking.save();

    console.log('✅ Home visit booking saved:', {
      id: savedBooking._id,
      physioPhone: savedBooking.physioPhone,
      bookingDate: savedBooking.bookingDate,
      timeSlot: savedBooking.timeSlot,
    });

    // Create therapy package record if booking a package
    let therapyPackage = null;
    if (isPackageBooking) {
      console.log('📦 Creating therapy package record for home visit booking:', { patientPhone: phoneNumber, packageType });

      // Map packageType to our schema format
      const packageTypeMap = {
        'sevenDays': '7-day',
        'fourteenDays': '14-day',
        'twentyFiveDays': '25-day'
      };

      const mappedPackageType = packageTypeMap[packageType];
      const startDate = new Date();
      const endDate = new Date();

      // Calculate end date based on package type
      if (mappedPackageType === '7-day') {
        endDate.setDate(startDate.getDate() + 7);
      } else if (mappedPackageType === '14-day') {
        endDate.setDate(startDate.getDate() + 14);
      } else if (mappedPackageType === '25-day') {
        endDate.setDate(startDate.getDate() + 25);
      }

      // Calculate total sessions
      const totalSessions = numberOfSessions || parseInt(mappedPackageType.split('-')[0]);

      const TherapyPackage = require('../models/TherapyPackage');
      therapyPackage = new TherapyPackage({
        patientId: phoneNumber,
        packageType: mappedPackageType,
        startDate,
        endDate,
        isActive: true,
        physioPhone: physio.phoneNumber,
        totalSessions
      });

      console.log('📦 Therapy package object created:', {
        patientId: therapyPackage.patientId,
        packageType: therapyPackage.packageType,
        startDate: therapyPackage.startDate.toISOString(),
        endDate: therapyPackage.endDate.toISOString(),
        isActive: therapyPackage.isActive
      });

      await therapyPackage.save();
      console.log(`✅ Therapy package SAVED to database: ${mappedPackageType} for patient ${phoneNumber} until ${endDate.toISOString().split('T')[0]}`);
      console.log(`✅ Therapy package ID: ${therapyPackage._id}`);
    } else {
      console.log('ℹ️ Not a package booking, skipping therapy package creation. packageType:', packageType);
    }

    res.status(201).json({
      success: true,
      message: 'Home visit booking created successfully',
      data: savedBooking,
      therapyPackage: therapyPackage ? {
        id: therapyPackage._id,
        packageType: therapyPackage.packageType,
        endDate: therapyPackage.endDate.toISOString().split('T')[0]
      } : null
    });
  } catch (error) {
    console.error('Error creating home visit booking:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating home visit booking',
      error: error.message,
    });
  }
};

// Create Offline Appointment Booking
exports.createOfflineBooking = async (req, res) => {
  try {
    const {
      phoneNumber,
      physioId,
      physioName,
      bookingDate,
      timeSlot,
      clinicAddress,
      clinicLocation,
      problemDescription,
      estimatedAmount,
      patientName,
    } = req.body;

    // Validate required fields
    if (!phoneNumber || !physioId || !bookingDate || !timeSlot) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields',
      });
    }

    // Verify physiotherapist exists
    const physio = await Physiotherapist.findById(physioId);
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Fetch patient to get referring doctor information
    const Patient = require('../models/Patient');
    const Doctor = require('../models/Doctor');
    
    let referredDoctorId = null;
    let referredDoctorPhone = null;
    let referredDoctorName = null;
    
    const patient = await Patient.findOne({ phoneNumber });
    if (patient && patient.referredBy) {
      referredDoctorId = patient.referredBy;
      referredDoctorPhone = patient.referredDoctorPhone;
      referredDoctorName = patient.referredDoctorName;
      
      // If we have doctor ID but missing name/phone, fetch doctor details
      if (!referredDoctorPhone || !referredDoctorName) {
        const doctor = await Doctor.findById(patient.referredBy);
        if (doctor) {
          referredDoctorPhone = doctor.phoneNumber;
          referredDoctorName = doctor.fullName;
        }
      }
    }

    // Check for active therapy package - patients cannot book if they have an active package
    const TherapyPackage = require('../models/TherapyPackage');
    
    // Deactivate any expired packages before validation
    await TherapyPackage.deactivateExpiredPackages();
    
    console.log('🔍 Checking for active therapy packages for patient:', phoneNumber);
    const activePackage = await TherapyPackage.hasActivePackage(phoneNumber);

    if (activePackage) {
      const endDateFormatted = activePackage.endDate.toISOString().split('T')[0];
      console.error(`❌ Offline booking rejected: Patient ${phoneNumber} has active ${activePackage.packageType} package until ${endDateFormatted}`);
      return res.status(400).json({
        success: false,
        message: `You already have an active ${activePackage.packageType} therapy package until ${endDateFormatted}. You cannot book individual appointments during this period.`
      });
    }
    console.log('✅ No active therapy package found - proceeding with offline booking');

    const offlineBooking = new OfflineBooking({
      patientPhone: phoneNumber,
      patientName,
      physioId,
      physioPhone: physio.phoneNumber, // Add physiotherapist's phone number
      physioName: physio.fullName || physioName,
      referredDoctorId,
      referredDoctorPhone,
      referredDoctorName,
      bookingDate: parseBookingDate(bookingDate), // Use helper to parse date correctly
      timeSlot,
      clinicAddress: clinicAddress || physio.clinicAddress || 'Clinic',
      clinicLocation: clinicLocation || physio.location,
      problemDescription,
      estimatedAmount: estimatedAmount || physio.offlineConsultationFee || 400,
      consultationFee: physio.offlineConsultationFee || 400,
    });

    const savedBooking = await offlineBooking.save();

    res.status(201).json({
      success: true,
      message: 'Offline appointment booking created successfully',
      data: savedBooking,
    });
  } catch (error) {
    console.error('Error creating offline booking:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating offline booking',
      error: error.message,
    });
  }
};

// Create Online Consultation Booking
exports.createOnlineBooking = async (req, res) => {
  try {
    const {
      phoneNumber,
      physioId,
      physioName,
      bookingDate,
      timeSlot,
      consultationType,
      problemDescription,
      estimatedAmount,
      patientName,
      paymentMethod,
      // Package fields
      packageType,
      numberOfSessions,
      packagePrice,
      sessionFee,
      totalAmount,
    } = req.body;

    // Validate required fields
    if (!phoneNumber || !physioId || !bookingDate || !timeSlot) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields',
      });
    }

    // Verify physiotherapist exists
    const physio = await Physiotherapist.findById(physioId);
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Fetch patient to get referring doctor information
    const Patient = require('../models/Patient');
    const Doctor = require('../models/Doctor');
    
    let referredDoctorId = null;
    let referredDoctorPhone = null;
    let referredDoctorName = null;
    
    const patient = await Patient.findOne({ phoneNumber });
    if (patient && patient.referredBy) {
      referredDoctorId = patient.referredBy;
      referredDoctorPhone = patient.referredDoctorPhone;
      referredDoctorName = patient.referredDoctorName;
      
      // If we have doctor ID but missing name/phone, fetch doctor details
      if (!referredDoctorPhone || !referredDoctorName) {
        const doctor = await Doctor.findById(patient.referredBy);
        if (doctor) {
          referredDoctorPhone = doctor.phoneNumber;
          referredDoctorName = doctor.fullName;
        }
      }
    }

    // Determine if this is a package booking or single session
    const isPackageBooking = packageType && packageType !== 'perConsultation';
    const isIndividualBooking = !packageType || packageType === 'perConsultation';
    
    // Import TherapyPackage model for package validation and creation
    const TherapyPackage = require('../models/TherapyPackage');
    
    // Deactivate any expired packages before validation
    await TherapyPackage.deactivateExpiredPackages();
    
    // Check for active therapy package if booking individual appointment
    if (isIndividualBooking) {
      console.log('🔍 Checking for active therapy packages for patient:', phoneNumber);
      const activePackage = await TherapyPackage.hasActivePackage(phoneNumber);

      if (activePackage) {
        const endDateFormatted = activePackage.endDate.toISOString().split('T')[0];
        console.error(`❌ Booking rejected: Patient ${phoneNumber} has active ${activePackage.packageType} package until ${endDateFormatted}`);
        return res.status(400).json({
          success: false,
          message: `You already have an active ${activePackage.packageType} therapy package until ${endDateFormatted}. You cannot book individual appointments during this period.`
        });
      }
      console.log('✅ No active therapy package found - proceeding with individual booking');
    }
    
    // IMPORTANT: For package bookings, check if a pending/confirmed parent booking already exists
    if (isPackageBooking) {
      const existingPackageBooking = await OnlineBooking.findOne({
        patientPhone: phoneNumber,
        physioId: physioId,
        packageType: packageType,
        parentPackageBookingId: null, // Only look for parent bookings
        status: { $in: ['pending', 'confirmed'] }
      });
      
      if (existingPackageBooking) {
        console.log('⚠️ Package booking already exists for this patient/physio/package combination');
        return res.status(400).json({
          success: false,
          message: 'A booking for this package already exists. Please wait for physio to accept or contact support.',
          existingBooking: existingPackageBooking
        });
      }
    }
    
    // IMPORTANT: For individual bookings, check if a pending/confirmed booking already exists on the same date/time
    if (isIndividualBooking) {
      const duplicateBooking = await OnlineBooking.findOne({
        patientPhone: phoneNumber,
        physioId: physioId,
        bookingDate: parseBookingDate(bookingDate),
        timeSlot: timeSlot,
        status: { $in: ['pending', 'confirmed'] }
      });
      
      if (duplicateBooking) {
        console.log('⚠️ Booking already exists for this date/time/physio combination');
        return res.status(400).json({
          success: false,
          message: `You already have a booking with ${physio.fullName || 'this physiotherapist'} on this date and time. Please choose a different time slot.`
        });
      }
    }
    
    // Calculate final amount based on booking type
    let finalSessionFee = sessionFee || physio.onlineConsultationFee || 300;
    let finalTotalAmount;
    
    if (isPackageBooking && totalAmount) {
      // Use package pricing if provided
      finalTotalAmount = totalAmount;
      console.log(`📦 Package booking: ${packageType} for ${numberOfSessions} sessions = ₹${finalTotalAmount}`);
    } else {
      // Use per-consultation pricing
      finalTotalAmount = totalAmount || estimatedAmount || finalSessionFee;
      console.log(`💰 Single session: ₹${finalSessionFee} = ₹${finalTotalAmount}`);
    }

    const onlineBooking = new OnlineBooking({
      patientPhone: phoneNumber,
      patientName,
      physioId,
      physioPhone: physio.phoneNumber,
      physioName: physio.fullName || physioName,
      referredDoctorId,
      referredDoctorPhone,
      referredDoctorName,
      bookingDate: parseBookingDate(bookingDate),
      timeSlot,
      consultationType: consultationType || 'general',
      problemDescription,
      packageType: packageType || 'perConsultation',
      numberOfSessions: numberOfSessions || 1,
      estimatedAmount: finalTotalAmount,
      consultationFee: finalSessionFee,
      sessionFee: finalSessionFee,
      packagePrice: packagePrice,
      totalAmount: finalTotalAmount,
      paymentMethod: paymentMethod || 'online',
    });

    const savedBooking = await onlineBooking.save();

    console.log('✅ Online booking saved:', {
      id: savedBooking._id,
      physioPhone: savedBooking.physioPhone,
      bookingDate: savedBooking.bookingDate,
      timeSlot: savedBooking.timeSlot,
    });

    // Create therapy package record if booking a package
    let therapyPackage = null;
    if (isPackageBooking) {
      console.log('📦 Creating therapy package record for online booking:', { patientPhone: phoneNumber, packageType });

      // Map packageType to our schema format
      const packageTypeMap = {
        'sevenDays': '7-day',
        'fourteenDays': '14-day',
        'twentyFiveDays': '25-day'
      };

      const mappedPackageType = packageTypeMap[packageType];
      const startDate = new Date();
      const endDate = new Date();

      // Calculate end date based on package type
      if (mappedPackageType === '7-day') {
        endDate.setDate(startDate.getDate() + 7);
      } else if (mappedPackageType === '14-day') {
        endDate.setDate(startDate.getDate() + 14);
      } else if (mappedPackageType === '25-day') {
        endDate.setDate(startDate.getDate() + 25);
      }

      // Calculate total sessions
      const totalSessions = numberOfSessions || parseInt(mappedPackageType.split('-')[0]);

      therapyPackage = new TherapyPackage({
        patientId: phoneNumber,
        packageType: mappedPackageType,
        startDate,
        endDate,
        isActive: true,
        physioPhone: physio.phoneNumber,
        totalSessions
      });

      console.log('📦 Therapy package object created:', {
        patientId: therapyPackage.patientId,
        packageType: therapyPackage.packageType,
        startDate: therapyPackage.startDate.toISOString(),
        endDate: therapyPackage.endDate.toISOString(),
        isActive: therapyPackage.isActive
      });

      await therapyPackage.save();
      console.log(`✅ Therapy package SAVED to database: ${mappedPackageType} for patient ${phoneNumber} until ${endDate.toISOString().split('T')[0]}`);
      console.log(`✅ Therapy package ID: ${therapyPackage._id}`);
    } else {
      console.log('ℹ️ Not a package booking, skipping therapy package creation. packageType:', packageType);
    }

    res.status(201).json({
      success: true,
      message: 'Online consultation booking created successfully',
      data: savedBooking,
      therapyPackage: therapyPackage ? {
        id: therapyPackage._id,
        packageType: therapyPackage.packageType,
        endDate: therapyPackage.endDate.toISOString().split('T')[0]
      } : null
    });
  } catch (error) {
    console.error('Error creating online booking:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating online booking',
      error: error.message,
    });
  }
};

// Get all home visit bookings for a patient
exports.getPatientHomeVisitBookings = async (req, res) => {
  try {
    const { phoneNumber } = req.query;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required',
      });
    }

    const bookings = await HomeVisitBooking.find({ patientPhone: phoneNumber })
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: bookings,
    });
  } catch (error) {
    console.error('Error fetching home visit bookings:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching bookings',
      error: error.message,
    });
  }
};

// Get all offline bookings for a patient
exports.getPatientOfflineBookings = async (req, res) => {
  try {
    const { phoneNumber } = req.query;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required',
      });
    }

    const bookings = await OfflineBooking.find({ patientPhone: phoneNumber })
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: bookings,
    });
  } catch (error) {
    console.error('Error fetching offline bookings:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching bookings',
      error: error.message,
    });
  }
};

// Get all online bookings for a patient
exports.getPatientOnlineBookings = async (req, res) => {
  try {
    const { phoneNumber } = req.query;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required',
      });
    }

    const bookings = await OnlineBooking.find({ patientPhone: phoneNumber })
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: bookings,
    });
  } catch (error) {
    console.error('Error fetching online bookings:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching bookings',
      error: error.message,
    });
  }
};

// Get physio bookings by type
exports.getPhysioHomeVisitBookings = async (req, res) => {
  try {
    const { physioId } = req.query;

    if (!physioId) {
      return res.status(400).json({
        success: false,
        message: 'Physio ID is required',
      });
    }

    const bookings = await HomeVisitBooking.find({ physioId })
      .sort({ bookingDate: 1 });

    res.status(200).json({
      success: true,
      data: bookings,
    });
  } catch (error) {
    console.error('Error fetching physio home visit bookings:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching bookings',
      error: error.message,
    });
  }
};

// Update booking status
exports.updateBookingStatus = async (req, res) => {
  try {
    const { bookingId, bookingType, status } = req.body;

    if (!bookingId || !bookingType || !status) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields',
      });
    }

    let booking;
    const updateData = { status };

    if (bookingType === 'home_visit') {
      booking = await HomeVisitBooking.findByIdAndUpdate(bookingId, updateData, { new: true });
    } else if (bookingType === 'offline_appointment') {
      booking = await OfflineBooking.findByIdAndUpdate(bookingId, updateData, { new: true });
    } else if (bookingType === 'online_consultation') {
      booking = await OnlineBooking.findByIdAndUpdate(bookingId, updateData, { new: true });
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking type',
      });
    }

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Booking status updated successfully',
      data: booking,
    });
  } catch (error) {
    console.error('Error updating booking status:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating booking status',
      error: error.message,
    });
  }
};

// Cancel booking
exports.cancelBooking = async (req, res) => {
  try {
    const { bookingId, bookingType } = req.body;

    if (!bookingId || !bookingType) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields',
      });
    }

    let booking;

    if (bookingType === 'home_visit') {
      booking = await HomeVisitBooking.findByIdAndUpdate(bookingId, { status: 'cancelled' }, { new: true });
    } else if (bookingType === 'offline_appointment') {
      booking = await OfflineBooking.findByIdAndUpdate(bookingId, { status: 'cancelled' }, { new: true });
    } else if (bookingType === 'online_consultation') {
      booking = await OnlineBooking.findByIdAndUpdate(bookingId, { status: 'cancelled' }, { new: true });
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking type',
      });
    }

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Booking cancelled successfully',
      data: booking,
    });
  } catch (error) {
    console.error('Error cancelling booking:', error);
    res.status(500).json({
      success: false,
      message: 'Error cancelling booking',
      error: error.message,
    });
  }
};

// Submit Progress Form and Complete Appointment
exports.submitProgressForm = async (req, res) => {
  try {
    const {
      bookingId,
      bookingType,
      physioPhone,
      progressForm
    } = req.body;

    // Validate required fields
    if (!bookingId || !bookingType || !physioPhone || !progressForm) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields: bookingId, bookingType, physioPhone, and progressForm are required',
      });
    }

    // Validate progress form fields
    const {
      treatmentSummary,
      progressNotes,
      exercisesRecommended,
      nextSteps,
      outcomeAssessment,
      physiotherapistRemarks
    } = progressForm;

    if (!treatmentSummary || !progressNotes) {
      return res.status(400).json({
        success: false,
        message: 'Treatment summary and progress notes are required',
      });
    }

    let booking;
    const progressFormData = {
      progressForm: {
        treatmentSummary,
        progressNotes,
        exercisesRecommended: exercisesRecommended || '',
        nextSteps: nextSteps || '',
        outcomeAssessment: outcomeAssessment || '',
        physiotherapistRemarks: physiotherapistRemarks || '',
        completedAt: new Date(),
        completedBy: physioPhone
      },
      status: 'completed'
    };

    // Update the appropriate booking model
    if (bookingType === 'home_visit') {
      booking = await HomeVisitBooking.findById(bookingId);
      if (!booking) {
        return res.status(404).json({
          success: false,
          message: 'Home visit booking not found',
        });
      }
      
      // Verify physiotherapist is authorized
      if (booking.physioPhone !== physioPhone) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized: You are not the assigned physiotherapist for this booking',
        });
      }

      Object.assign(booking, progressFormData);
      await booking.save();
      
    } else if (bookingType === 'offline_appointment') {
      booking = await OfflineBooking.findById(bookingId);
      if (!booking) {
        return res.status(404).json({
          success: false,
          message: 'Offline appointment booking not found',
        });
      }
      
      // Verify physiotherapist is authorized
      if (booking.physioPhone !== physioPhone) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized: You are not the assigned physiotherapist for this booking',
        });
      }

      Object.assign(booking, progressFormData);
      await booking.save();
      
    } else if (bookingType === 'online_consultation') {
      booking = await OnlineBooking.findById(bookingId);
      if (!booking) {
        return res.status(404).json({
          success: false,
          message: 'Online consultation booking not found',
        });
      }
      
      // Verify physiotherapist is authorized
      if (booking.physioPhone !== physioPhone) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized: You are not the assigned physiotherapist for this booking',
        });
      }

      Object.assign(booking, progressFormData);
      await booking.save();
      
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking type. Must be: home_visit, offline_appointment, or online_consultation',
      });
    }

    console.log(`✅ Progress form submitted for ${bookingType} booking ${bookingId} by physio ${physioPhone}`);

    res.status(200).json({
      success: true,
      message: 'Progress form submitted and appointment marked as completed',
      data: booking,
    });
  } catch (error) {
    console.error('Error submitting progress form:', error);
    res.status(500).json({
      success: false,
      message: 'Error submitting progress form',
      error: error.message,
    });
  }
};

// Get Home Visit Booking by ID
exports.getHomeVisitBookingById = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const booking = await HomeVisitBooking.findById(bookingId);
    
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Home visit booking not found',
      });
    }
    
    res.status(200).json(booking);
  } catch (error) {
    console.error('Error fetching home visit booking:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching booking',
      error: error.message,
    });
  }
};

// Get Offline Booking by ID
exports.getOfflineBookingById = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const booking = await OfflineBooking.findById(bookingId);
    
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Offline booking not found',
      });
    }
    
    res.status(200).json(booking);
  } catch (error) {
    console.error('Error fetching offline booking:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching booking',
      error: error.message,
    });
  }
};

// Get Online Booking by ID
exports.getOnlineBookingById = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const booking = await OnlineBooking.findById(bookingId);
    
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Online consultation booking not found',
      });
    }
    
    res.status(200).json(booking);
  } catch (error) {
    console.error('Error fetching online booking:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching booking',
      error: error.message,
    });
  }
};
