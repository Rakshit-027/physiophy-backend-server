const express = require('express');
const path = require('path');
const router = express.Router();
const Booking = require('../models/Booking');
const HomeVisitBooking = require('../models/HomeVisitBooking');
const OnlineBooking = require('../models/OnlineBooking');
const Physiotherapist = require('../models/Physiotherapist');
const TherapyPackage = require('../models/TherapyPackage');
const bookingController = require('../controllers/bookingController');
const NotificationService = require('../services/notificationService');

// Serve Razorpay checkout page
router.get('/razorpay-checkout', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/razorpay-checkout.html'));
});

// Book Appointment
router.post('/book-appointment', async (req, res) => {
  console.log('--- /book-appointment endpoint hit ---');
  const { 
    patientPhone, 
    patientName, 
    physioPhone, 
    physioName,
    doctorPhone, 
    doctorName,
    date, 
    time, 
    duration, 
    charges, 
    serviceType, 
    paymentMethod, 
    paymentId,
    packageType,  // New: package type (perConsultation, sevenDays, etc.)
    numberOfSessions // New: for per consultation packages
  } = req.body;
  
  console.log('Received booking payload:', req.body);
  
  // Check required fields
  if (!patientPhone || !physioPhone || !date || !time || !duration || !charges || !serviceType) {
    const missingFields = [];
    if (!patientPhone) missingFields.push('patientPhone');
    if (!physioPhone) missingFields.push('physioPhone');
    if (!date) missingFields.push('date');
    if (!time) missingFields.push('time');
    if (!duration) missingFields.push('duration');
    if (!charges) missingFields.push('charges');
    if (!serviceType) missingFields.push('serviceType');
    console.error(`Missing fields in book-appointment: ${missingFields.join(', ')} | Payload: ${JSON.stringify(req.body)}`);
    return res.status(400).json({ success: false, error: `Missing fields: ${missingFields.join(', ')}` });
  }
  
  if (isNaN(parseFloat(duration)) || parseFloat(duration) <= 0) {
    console.error(`Invalid duration: ${duration} | Payload: ${JSON.stringify(req.body)}`);
    return res.status(400).json({ success: false, error: 'Duration must be a positive number' });
  }
  
  if (isNaN(parseFloat(charges)) || parseFloat(charges) <= 0) {
    console.error(`Invalid charges: ${charges} | Payload: ${JSON.stringify(req.body)}`);
    return res.status(400).json({ success: false, error: 'Charges must be a positive number' });
  }
  
  try {
    // Load patient and physiotherapist data to get names if not provided
    let finalPatientName = patientName;
    let finalPhysioName = physioName;
    let finalDoctorName = doctorName;
    
    const Patient = require('../models/Patient');
    const Physiotherapist = require('../models/Physiotherapist');
    const Doctor = require('../models/Doctor');
    const pricingService = require('../services/pricingService');
    
    // Get patient name if not provided
    if (!finalPatientName) {
      const patient = await Patient.findOne({ phoneNumber: patientPhone });
      if (patient) {
        finalPatientName = patient.fullName;
      }
    }
    
    // Get physio and validate pricing
    let physio = null;
    let packageDetails = null;
    
    if (!finalPhysioName) {
      physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });
      if (physio) {
        finalPhysioName = physio.fullName;
      }
    } else {
      // Still need to fetch physio for pricing validation
      physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });
    }
    
    // Get doctor name if doctor phone is provided but name is not
    if (doctorPhone && !finalDoctorName) {
      const doctor = await Doctor.findOne({ phoneNumber: doctorPhone });
      if (doctor) {
        finalDoctorName = doctor.fullName;
      }
    }

    // Calculate and validate pricing if packageType is provided
    if (packageType && physio && physio.designation && physio.specializations) {
      const chargesResult = pricingService.calculateBookingCharges(
        physio,
        packageType,
        numberOfSessions || 1
      );

      if (chargesResult.success) {
        packageDetails = {
          designation: physio.designation,
          specialization: physio.specializations,
          basePrice: chargesResult.basePrice,
          taxRate: chargesResult.taxRate,
          tax: chargesResult.tax,
          totalCharges: chargesResult.totalCharges
        };

        console.log(`✅ Pricing validated: ${packageType} | Base: ₹${chargesResult.basePrice} | Tax: ₹${chargesResult.tax} | Total: ₹${chargesResult.totalCharges}`);
      } else {
        console.warn('⚠️ Could not calculate pricing details:', chargesResult.error);
      }
    }
    
    // Determine payment status based on payment method
    let paymentStatus = 'pending';
    if (paymentMethod === 'online' && paymentId) {
      paymentStatus = 'done'; // Online payment successful
    } else if (paymentMethod === 'cash') {
      paymentStatus = 'pending'; // Cash payment to be confirmed by physiotherapist
    }

    // Therapy Package Validation and Creation Logic
    const isPackageBooking = packageType && ['sevenDays', 'fourteenDays', 'twentyFiveDays'].includes(packageType);
    const isIndividualBooking = !packageType || packageType === 'perConsultation';

    // Deactivate any expired packages before validation
    await TherapyPackage.deactivateExpiredPackages();

    // Check for active therapy package if booking individual appointment
    if (isIndividualBooking) {
      console.log('🔍 Checking for active therapy packages for patient:', patientPhone);
      const activePackage = await TherapyPackage.hasActivePackage(patientPhone);

      if (activePackage) {
        const endDateFormatted = activePackage.endDate.toISOString().split('T')[0];
        console.error(`❌ Booking rejected: Patient ${patientPhone} has active ${activePackage.packageType} package until ${endDateFormatted}`);
        return res.status(400).json({
          success: false,
          error: `You already have an active ${activePackage.packageType} therapy package until ${endDateFormatted}. You cannot book individual appointments during this period.`
        });
      }
      console.log('✅ No active therapy package found - proceeding with individual booking');
    }

    // Create therapy package record if booking a package
    let therapyPackage = null;
    if (isPackageBooking) {
      console.log('📦 Creating therapy package record for:', { patientPhone, packageType });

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

      // Calculate total sessions (assuming 1 session per day for simplicity)
      const totalSessions = parseInt(mappedPackageType.split('-')[0]);

      therapyPackage = new TherapyPackage({
        patientId: patientPhone,
        packageType: mappedPackageType,
        startDate,
        endDate,
        isActive: true,
        physioPhone,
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
      console.log(`✅ Therapy package SAVED to database: ${mappedPackageType} for patient ${patientPhone} until ${endDate.toISOString().split('T')[0]}`);
      console.log(`✅ Therapy package ID: ${therapyPackage._id}`);
    } else {
      console.log('ℹ️ Not a package booking, skipping therapy package creation. packageType:', packageType);
    }

    const booking = new Booking({
      patientPhone,
      patientName: finalPatientName || '',
      physioPhone,
      physioName: finalPhysioName || '',
      doctorPhone: doctorPhone || null,
      doctorName: finalDoctorName || '',
      date,
      time,
      duration: parseFloat(duration),
      charges: parseFloat(charges),
      serviceType,
      packageType: packageType || 'perConsultation',
      packageDetails: packageDetails || undefined,
      paymentMethod: paymentMethod || 'cash',
      paymentStatus,
      paymentId: paymentId || null,
    });
    
    await booking.save();
    console.log(`Appointment booked: ${patientPhone} (${finalPatientName}) with ${physioPhone} (${finalPhysioName})`);
    console.log(`Package details stored: ${JSON.stringify(packageDetails)}`);
    if (therapyPackage) {
      console.log(`Therapy package created with ID: ${therapyPackage._id}`);
    }
    
    // Send notification to doctor if doctor is associated with this booking
    if (doctorPhone) {
      const NotificationService = require('../services/notificationService');
      try {
        await NotificationService.createNotification({
          recipientPhone: doctorPhone,
          recipientType: 'doctor',
          type: 'new_patient_appointment',
          title: 'New Patient Appointment',
          message: `Your patient ${finalPatientName || 'Unknown'} has booked an appointment with physiotherapist ${finalPhysioName || 'Unknown'} on ${date} at ${time}.`,
          relatedId: booking._id.toString(),
          relatedType: 'booking',
          priority: 'high',
          metadata: { 
            bookingId: booking._id,
            patientName: finalPatientName,
            patientPhone,
            physioName: finalPhysioName,
            physioPhone,
            date,
            time
          }
        });
        console.log(`Notification sent to doctor ${doctorPhone} about new appointment`);
      } catch (notifError) {
        console.error('Failed to send notification to doctor:', notifError);
        // Don't stop the booking process if notification fails
      }
    }
    
    res.json({ success: true });
  } catch (error) {
    console.error(`Error booking appointment for ${patientPhone || 'unknown'}:`, error.message, '| Payload:', JSON.stringify(req.body));
    res.status(500).json({ success: false, error: `Failed to book appointment: ${error.message}` });
  }
});

// Get active therapy package for a patient
router.get('/active-package/:patientPhone', async (req, res) => {
  try {
    const { patientPhone } = req.params;

    if (!patientPhone) {
      return res.status(400).json({ success: false, error: 'Patient phone number is required' });
    }

    console.log(`🔍 Checking active therapy package for patient: ${patientPhone}`);

    // First, deactivate any expired packages
    const deactivateResult = await TherapyPackage.deactivateExpiredPackages();
    console.log(`🔄 Deactivated ${deactivateResult?.modifiedCount || 0} expired packages`);

    // Then check for active package with valid end date
    const currentDate = new Date();
    console.log(`📅 Current date for comparison: ${currentDate.toISOString()}`);
    
    const activePackage = await TherapyPackage.findOne({
      patientId: patientPhone,
      isActive: true,
      endDate: { $gte: currentDate }
    }).sort({ createdAt: -1 }); // Get the most recent active package

    console.log(`🔍 Active package query result:`, activePackage ? {
      id: activePackage._id,
      packageType: activePackage.packageType,
      startDate: activePackage.startDate.toISOString(),
      endDate: activePackage.endDate.toISOString(),
      isActive: activePackage.isActive
    } : 'null');

    if (activePackage) {
      const endDateFormatted = activePackage.endDate.toISOString().split('T')[0];
      console.log(`✅ Active package found: ${activePackage.packageType} until ${endDateFormatted}`);

      res.json({
        success: true,
        hasActivePackage: true,
        package: {
          id: activePackage._id,
          packageType: activePackage.packageType,
          startDate: activePackage.startDate.toISOString().split('T')[0],
          endDate: endDateFormatted,
          physioPhone: activePackage.physioPhone,
          totalSessions: activePackage.totalSessions,
          sessionsCompleted: activePackage.sessionsCompleted
        }
      });
    } else {
      console.log(`✅ No active package found for patient: ${patientPhone}`);
      res.json({
        success: true,
        hasActivePackage: false,
        package: null
      });
    }
  } catch (error) {
    console.error(`Error fetching active package for ${req.params.patientPhone}:`, error);
    res.status(500).json({ success: false, error: 'Failed to fetch active package status' });
  }
});

// Razorpay order creation for online payment
router.post('/create-razorpay-order', bookingController.createRazorpayOrder);

// Razorpay checkout URL creation for web browser
router.post('/create-razorpay-checkout-url', bookingController.createRazorpayCheckoutUrl);

// Verify Razorpay payment
router.post('/verify-payment', bookingController.verifyPayment);

// Serve Razorpay checkout page
router.get('/razorpay-checkout', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/razorpay-checkout.html'));
});

// IMPORTANT: Pricing and calculate-charges routes MUST come before /patient-appointments/:phoneNumber
// because Express routes are matched in order, and :phoneNumber would match anything

// Simplified pricing endpoint with query params (for PatientDashboard compatibility)
router.get('/pricing', async (req, res) => {
  try {
    const { physioPhone } = req.query;

    console.log('🎯 Pricing endpoint hit (query params)!');
    console.log(`📞 Requested physioPhone: ${physioPhone}`);

    if (!physioPhone) {
      console.warn('⚠️ physioPhone is empty or undefined');
      return res.status(400).json({
        success: false,
        error: 'Physiotherapist phone is required'
      });
    }

    // Fetch physiotherapist details
    console.log(`🔍 Looking up physiotherapist with phoneNumber: ${physioPhone}`);
    const physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });

    if (!physio) {
      return res.status(404).json({
        success: false,
        error: 'Physiotherapist not found'
      });
    }

    console.log(`✅ Physiotherapist found: ${physio.fullName}`);

    // Check both specialization and specializations fields
    const specialization = physio.specialization || physio.specializations;
    const designation = physio.designation || 'Senior';

    if (!specialization) {
      return res.status(400).json({
        success: false,
        error: 'Physiotherapist specialization not set'
      });
    }

    // Get all packages for the physiotherapist
    const { getAllPackagesForPhysio } = require('../services/pricingService');
    const packages = await getAllPackagesForPhysio({
      ...physio.toObject(),
      designation,
      specializations: specialization
    });

    if (!packages || !packages.success) {
      return res.status(400).json({
        success: false,
        error: 'No pricing information available'
      });
    }

    console.log(`✅ Pricing fetched for ${physio.fullName} (${designation} - ${specialization})`);

    // Return simplified pricing structure for frontend compatibility
    return res.json({
      success: true,
      pricing: {
        perSessionPrice: packages.perConsultation,
        perConsultation: packages.perConsultation,
        packages: packages.packages,
        designation,
        specialization,
        isCustom: packages.isCustom || false,
        source: packages.source || 'database'
      }
    });
  } catch (error) {
    console.error('❌ Error fetching pricing:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch pricing information'
    });
  }
});

// Get pricing for a physiotherapist
router.get('/appointments/pricing/:physioPhone', async (req, res) => {
  try {
    const { physioPhone } = req.params;
    const { packageType } = req.query;

    console.log('🎯 Pricing endpoint hit!');
    console.log(`📞 Requested physioPhone: ${physioPhone}`);
    console.log(`📦 Package type query: ${packageType}`);

    if (!physioPhone) {
      console.warn('⚠️ physioPhone is empty or undefined');
      return res.status(400).json({
        success: false,
        error: 'Physiotherapist phone is required'
      });
    }

    // Fetch physiotherapist details
    console.log(`🔍 Looking up physiotherapist with phoneNumber: ${physioPhone}`);
    const physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });
    console.log(`📋 Query result:`, physio ? 'Found' : 'Not found');

    if (!physio) {
      return res.status(404).json({
        success: false,
        error: 'Physiotherapist not found'
      });
    }

    // Check both specialization and specializations fields
    const specialization = physio.specialization || physio.specializations;
    
    // If designation is missing, default to "Senior"
    const designation = physio.designation || 'Senior';
    
    if (!specialization) {
      console.warn('⚠️ Missing specialization for physio:', {
        id: physio._id,
        name: physio.fullName,
        designation: designation,
        specialization: specialization,
        allFields: Object.keys(physio.toObject ? physio.toObject() : physio)
      });
      return res.status(400).json({
        success: false,
        error: 'Physiotherapist specialization not set'
      });
    }

    // Import pricing service
    const { getPricingForUI, getAllPackagesForPhysio } = require('../services/pricingService');

    // Create a physio object with default designation if missing
    const physioForPricing = {
      ...physio.toObject ? physio.toObject() : physio,
      designation: designation,
      specializations: specialization
    };

    // Get all packages for the physiotherapist
    const packages = await getAllPackagesForPhysio(physioForPricing);

    if (!packages) {
      return res.status(400).json({
        success: false,
        error: 'No pricing information available for this physiotherapist'
      });
    }

    console.log(`✅ Pricing fetched for ${physio.fullName} (${designation} - ${specialization})`);

    res.json({
      success: true,
      data: {
        physioName: physio.fullName,
        physioPhone: physio.phoneNumber,
        designation: designation,
        specialization: specialization,
        pricing: packages
      }
    });
  } catch (error) {
    console.error('Error fetching pricing:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Calculate booking charges based on package type
router.post('/appointments/calculate-charges', async (req, res) => {
  try {
    const { physioPhone, packageType } = req.body;

    if (!physioPhone || !packageType) {
      return res.status(400).json({
        success: false,
        error: 'physioPhone and packageType are required'
      });
    }

    const pricingService = require('../services/pricingService');
    const physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });

    if (!physio) {
      return res.status(404).json({
        success: false,
        error: 'Physiotherapist not found'
      });
    }

    const chargesResult = pricingService.calculateBookingCharges(physio, packageType);

    if (!chargesResult.success) {
      return res.status(400).json(chargesResult);
    }

    console.log(`💰 Charges calculated for ${packageType} package: ₹${chargesResult.totalCharges}`);

    res.json({
      success: true,
      data: chargesResult
    });
  } catch (error) {
    console.error('Error calculating charges:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/patient-appointments/:phoneNumber', async (req, res) => {
  const { phoneNumber } = req.params;
  try {
    console.log(`📞 Fetching patient appointments for: ${phoneNumber}`);
    
    // Fetch regular bookings
    const regularBookings = await Booking.find({ patientPhone: phoneNumber });
    console.log(`📋 Found ${regularBookings.length} regular bookings`);
    
    // Fetch home visit bookings
    const homeVisitBookings = await HomeVisitBooking.find({ patientPhone: phoneNumber });
    console.log(`🏠 Found ${homeVisitBookings.length} home visit bookings`);
    
    // Process regular bookings
    const regularWithDetails = await Promise.all(
      regularBookings.map(async (booking) => {
        const physio = await Physiotherapist.findOne({ phoneNumber: booking.physioPhone });
        return {
          ...booking.toObject(),
          physioName: physio ? physio.fullName : 'Unknown Physiotherapist',
          physioPhone: booking.physioPhone,
          bookingType: 'regular',
        };
      })
    );
    
    // Process home visit bookings
    const homeVisitWithDetails = await Promise.all(
      homeVisitBookings.map(async (booking) => {
        return {
          ...booking.toObject(),
          bookingType: 'home_visit',
          // Map fields to match regular booking format
          date: booking.bookingDate, // Add date field for consistency
          time: booking.timeSlot,
          charges: booking.totalAmount,
          serviceType: 'Home Visit',
        };
      })
    );
    
    // Merge both arrays
    const allAppointments = [...regularWithDetails, ...homeVisitWithDetails];
    
    console.log(`📤 Total appointments: ${allAppointments.length} (${regularWithDetails.length} regular + ${homeVisitWithDetails.length} home visit)`);
    res.json(allAppointments);
  } catch (error) {
    console.error('Error fetching patient appointments:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get booking by ID
router.get('/booking/:bookingId', async (req, res) => {
  const { bookingId } = req.params;
  try {
    // Try to find in regular bookings first
    let booking = await Booking.findById(bookingId);
    
    // If not found, try home visit bookings
    if (!booking) {
      const HomeVisitBooking = require('../models/HomeVisitBooking');
      booking = await HomeVisitBooking.findById(bookingId);
    }
    
    if (!booking) {
      return res.status(404).json({ success: false, error: 'Booking not found' });
    }
    res.json({ success: true, data: booking });
  } catch (error) {
    console.error('Error fetching booking:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/update-appointment-status', async (req, res) => {
  const { bookingId, status } = req.body;
  if (!bookingId || !status) {
    return res.status(400).json({ success: false, error: 'Booking ID and status are required' });
  }
  try {
    // Try to find in regular bookings first
    let booking = await Booking.findById(bookingId);
    let bookingType = 'regular';
    
    // If not found, try home visit bookings
    if (!booking) {
      booking = await HomeVisitBooking.findById(bookingId);
      bookingType = 'home_visit';
    }
    
    // If still not found, try online bookings
    if (!booking) {
      booking = await OnlineBooking.findById(bookingId);
      bookingType = 'online_consultation';
    }
    
    if (!booking) {
      console.log('❌ Booking not found with ID:', bookingId);
      return res.status(404).json({ success: false, error: 'Booking not found' });
    }
    
    console.log(`📝 Updating ${bookingType} booking status from ${booking.status} to ${status}`);
    
    const oldStatus = booking.status;
    booking.status = status;
    await booking.save();

    // Send notification when appointment is confirmed
    if (status === 'confirmed' && oldStatus !== 'confirmed') {
      // Get the correct date and time fields based on booking type
      const bookingDate = (bookingType === 'home_visit' || bookingType === 'online_consultation') ? booking.bookingDate : booking.date;
      const bookingTime = (bookingType === 'home_visit' || bookingType === 'online_consultation') ? booking.timeSlot : booking.time;
      
      await NotificationService.createNotification({
        recipientPhone: booking.patientPhone,
        recipientType: 'patient',
        type: 'appointment_confirmed',
        title: 'Appointment Confirmed',
        message: `Your appointment for ${bookingDate} at ${bookingTime} has been confirmed by the physiotherapist.`,
        relatedId: booking._id.toString(),
        relatedType: 'booking',
        priority: 'high',
        metadata: { 
          bookingId: booking._id,
          date: bookingDate,
          time: bookingTime,
          bookingType: bookingType
        }
      });
    }

    console.log('✅ Booking status updated successfully');
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating appointment status:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Update payment status (for physiotherapists to mark cash payments as received)
router.post('/update-payment-status', async (req, res) => {
  const { bookingId, paymentStatus } = req.body;
  console.log('Payment status update request:', req.body);
  
  if (!bookingId || !paymentStatus) {
    return res.status(400).json({ success: false, error: 'Booking ID and payment status are required' });
  }
  
  if (!['pending', 'done', 'failed'].includes(paymentStatus)) {
    return res.status(400).json({ success: false, error: 'Invalid payment status' });
  }
  
  try {
    // Try to find in regular bookings first
    let booking = await Booking.findById(bookingId);
    let bookingType = 'regular';
    
    // If not found, try home visit bookings
    if (!booking) {
      booking = await HomeVisitBooking.findById(bookingId);
      bookingType = 'home_visit';
    }
    
    // If still not found, try online bookings
    if (!booking) {
      booking = await OnlineBooking.findById(bookingId);
      bookingType = 'online_consultation';
    }
    
    if (!booking) {
      console.log('❌ Booking not found for payment update with ID:', bookingId);
      return res.status(404).json({ success: false, error: 'Booking not found' });
    }
    
    booking.paymentStatus = paymentStatus;
    await booking.save();
    
    console.log(`✅ Payment status updated for ${bookingType} booking ${bookingId}: ${paymentStatus}`);
    res.json({ success: true, message: 'Payment status updated successfully' });
  } catch (error) {
    console.error('Error updating payment status:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Reschedule Appointment
router.put('/reschedule-appointment/:bookingId', async (req, res) => {
  const { bookingId } = req.params;
  const { date, time, serviceType } = req.body;

  if (!date || !time) {
    return res.status(400).json({ success: false, error: 'New date and time are required for rescheduling' });
  }

  try {
    // Try to find in regular bookings first
    let booking = await Booking.findById(bookingId);
    let bookingType = 'regular';
    
    // If not found, try home visit bookings
    if (!booking) {
      booking = await HomeVisitBooking.findById(bookingId);
      bookingType = 'home_visit';
    }
    
    // If still not found, try online bookings
    if (!booking) {
      booking = await OnlineBooking.findById(bookingId);
      bookingType = 'online_consultation';
    }
    
    if (!booking) {
      console.log('❌ Booking not found for reschedule with ID:', bookingId);
      return res.status(404).json({ success: false, error: 'Booking not found' });
    }

    const oldDate = bookingType === 'regular' ? booking.date : booking.bookingDate;
    console.log(`📅 Rescheduling ${bookingType} booking from ${oldDate} to ${date}`);

    // Update date and time based on booking type
    if (bookingType === 'regular') {
      booking.date = date;
      booking.time = time;
      if (serviceType) {
        booking.serviceType = serviceType;
      }
    } else {
      // Both home_visit and online_consultation use bookingDate and timeSlot
      booking.bookingDate = date;
      booking.timeSlot = time;
    }
    
    booking.status = 'rescheduled';
    await booking.save();
    
    console.log('✅ Appointment rescheduled successfully');
    res.json({ success: true, message: 'Appointment rescheduled successfully' });
  } catch (error) {
    console.error(`Error rescheduling appointment ${bookingId}:`, error.message);
    res.status(500).json({ success: false, error: `Failed to reschedule appointment: ${error.message}` });
  }
});

// Get booked time slots for a physiotherapist on a specific date
router.get('/physio-bookings', async (req, res) => {
  try {
    const { physioId, date } = req.query;

    if (!physioId || !date) {
      return res.status(400).json({
        success: false,
        message: 'physioId and date are required',
      });
    }

    console.log('Fetching bookings for physioId:', physioId, 'on date:', date);

    // Find the physiotherapist to get their phone number
    const physio = await Physiotherapist.findById(physioId);
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Import the new booking models
    const HomeVisitBooking = require('../models/HomeVisitBooking');
    const OnlineBooking = require('../models/OnlineBooking');

    // Format date as ISO string for date comparison
    const dateObj = new Date(date);
    const startOfDay = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

    // Find all confirmed/pending bookings from all models
    const oldBookings = await Booking.find({
      physioPhone: physio.phoneNumber,
      date: date,
      status: { $in: ['pending', 'confirmed', 'rescheduled'] },
    });

    const homeVisitBookings = await HomeVisitBooking.find({
      physioId: physioId,
      bookingDate: { $gte: startOfDay, $lt: endOfDay },
      status: { $in: ['pending', 'confirmed', 'rescheduled'] },
    });

    const onlineBookings = await OnlineBooking.find({
      physioId: physioId,
      bookingDate: { $gte: startOfDay, $lt: endOfDay },
      status: { $in: ['pending', 'confirmed'] },
    });

    // Combine all bookings and convert to consistent format
    const allBookings = [
      ...oldBookings.map(b => ({
        ...(b.toObject ? b.toObject() : b),
        bookingType: 'standard',
      })),
      ...homeVisitBookings.map(b => ({
        ...(b.toObject ? b.toObject() : b),
        timeSlot: b.timeSlot,
        time: b.timeSlot,
        date: date,
        bookingType: 'home_visit',
      })),
      ...onlineBookings.map(b => ({
        ...(b.toObject ? b.toObject() : b),
        timeSlot: b.timeSlot,
        time: b.timeSlot,
        date: date,
        bookingType: 'online_consultation',
      })),
    ];

    console.log('Found bookings:', {
      oldBookings: oldBookings.length,
      homeVisitBookings: homeVisitBookings.length,
      onlineBookings: onlineBookings.length,
      total: allBookings.length,
    });

    console.log('🔍 Booking times being returned:', allBookings.map(b => ({
      time: b.time,
      timeSlot: b.timeSlot,
      status: b.status,
      type: b.bookingType,
    })));

    res.json({
      success: true,
      message: 'Bookings fetched successfully',
      data: allBookings,
    });
  } catch (error) {
    console.error('Error fetching physio bookings:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch bookings',
      error: error.message,
    });
  }
});

module.exports = router;