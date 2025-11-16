const Booking = require('../models/Booking');
const HomeVisitBooking = require('../models/HomeVisitBooking');
const Patient = require('../models/Patient');
const Physiotherapist = require('../models/Physiotherapist');
const Session = require('../models/Session');
const Bill = require('../models/Bill');
const notificationService = require('../services/notificationService');

// Save physiotherapist progress for a completed appointment
exports.saveProgress = async (req, res) => {
  try {
    const { appointmentId, assessment, treatment, paymentConfirmed, paymentMethod, followUpRequired, followUpNotes } = req.body;
    
    console.log('saveProgress called with:', { appointmentId, assessment, treatment, paymentConfirmed, paymentMethod, followUpRequired, followUpNotes });
    
    if (!appointmentId || !assessment || !treatment || !paymentConfirmed) {
      return res.status(400).json({ message: 'Missing required fields.' });
    }

    // Try to find the booking in regular bookings first
    let booking = await Booking.findById(appointmentId);
    let isHomeVisit = false;
    
    // If not found, try home visit bookings
    if (!booking) {
      booking = await HomeVisitBooking.findById(appointmentId);
      isHomeVisit = true;
    }
    
    if (!booking) {
      console.log('❌ Appointment not found with ID:', appointmentId);
      return res.status(404).json({ message: 'Appointment not found.' });
    }
    
    console.log(`📝 Saving progress for ${isHomeVisit ? 'home visit' : 'regular'} appointment`);

    // Find the patient by phone number
    const patient = await Patient.findOne({ phoneNumber: booking.patientPhone });
    if (!patient) {
      return res.status(404).json({ message: 'Patient not found.' });
    }

    // Create a new Session document
    const session = new Session({
      patientId: patient._id,
      date: new Date().toISOString(),
      notes: `Assessment: ${assessment}\n\nTreatment: ${treatment}`,
      therapistComments: followUpNotes || '',
      exercises: '',
      milestones: followUpRequired ? 'Follow-up required' : 'Session complete'
    });
    await session.save();

    // Add session reference to patient's progress
    if (!patient.progress) patient.progress = { sessions: [] };
    patient.progress.sessions.push(session._id);
    await patient.save();

    // Mark appointment as completed with payment information
    booking.status = 'completed';
    booking.paymentStatus = isHomeVisit ? 'paid' : 'done';
    booking.paymentMethod = paymentMethod || 'cash';
    await booking.save();

    // If cash payment was confirmed, generate a bill
    if (paymentConfirmed && paymentMethod === 'cash') {
      try {
        console.log('💰 Generating bill for cash payment...');
        
        // Calculate amounts (no GST for cash payments)
        const amount = booking.charges || booking.estimatedAmount || booking.consultationFee || 500;
        const tax = 0; // No GST for cash payments
        const totalAmount = amount;
        
        // Determine appointment date and time
        const appointmentDate = isHomeVisit 
          ? booking.bookingDate?.toISOString().split('T')[0] 
          : booking.date || new Date().toISOString().split('T')[0];
        const appointmentTime = isHomeVisit 
          ? booking.timeSlot 
          : booking.time || '00:00';
        
        // Create bill document
        const bill = new Bill({
          billNumber: `INV-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
          bookingId: booking._id,
          patientPhone: booking.patientPhone,
          patientName: booking.patientName,
          physioPhone: booking.physioPhone,
          physioName: booking.physioName,
          physioId: booking.physioId || null,
          appointmentDate: appointmentDate,
          appointmentTime: appointmentTime,
          serviceType: booking.bookingType || booking.serviceType || 'consultation',
          duration: booking.duration || 30,
          problemDescription: booking.problemDescription || '',
          amount: amount,
          tax: tax,
          taxRate: 0,
          totalAmount: totalAmount,
          currency: 'INR',
          packageType: booking.packageType || 'perConsultation',
          numberOfSessions: booking.numberOfSessions || 1,
          paymentMethod: 'cash',
          paymentStatus: 'done',
          status: 'issued',
          invoiceDate: new Date().toISOString().split('T')[0],
          billData: {
            invoiceNumber: `INV-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
            invoiceDate: new Date().toISOString().split('T')[0],
            paymentMethod: 'cash',
            description: `Physiotherapy Session - ${booking.bookingType || booking.serviceType || 'consultation'}`,
            subtotal: amount,
            taxAmount: tax,
            totalAmount: totalAmount,
          }
        });
        
        await bill.save();
        console.log('✅ Bill created for cash payment:', bill.billNumber);
        
        // Also store bill info in booking for reference
        booking.billId = bill._id.toString();
        booking.billNumber = bill.billNumber;
        booking.billGeneratedAt = new Date();
        booking.billData = bill.billData;
        await booking.save();
        console.log('✅ Bill information stored in booking document');
      } catch (billError) {
        console.error('❌ Error generating bill for cash payment:', billError.message);
        // Continue with appointment completion even if bill generation fails
      }
    }

    // Send notification to patient to rate/review physiotherapist
    try {
      const physioName = booking.physioName || 'the physiotherapist';
      await notificationService.createNotification({
        recipientPhone: patient.phoneNumber,
        recipientType: 'patient',
        type: 'appointment_completed_with_payment',
        title: 'Appointment Completed',
        message: `Your appointment with ${physioName} is completed and payment has been received. Please rate and review your experience!`,
        relatedId: booking._id,
        relatedType: 'booking',
        priority: 'high',
        channels: { push: true, sms: false, email: false },
        metadata: {
          physioPhone: booking.physioPhone,
          physioName: physioName,
          allowReview: true,
          bookingType: isHomeVisit ? 'home_visit' : 'regular'
        }
      });
    } catch (notifyErr) {
      console.error('Error sending notification to patient:', notifyErr);
    }
    
    console.log('✅ Progress saved and appointment completed');
    res.status(200).json({ message: 'Progress saved and appointment completed.' });
  } catch (error) {
    console.error('Error saving physio progress:', error);
    res.status(500).json({ message: 'Internal server error.', error: error.message });
  }
};
