const Razorpay = require('razorpay');
const Patient = require('../models/Patient');
const Physiotherapist = require('../models/Physiotherapist');
const Bill = require('../models/Bill');
require('dotenv').config();

exports.createRazorpayOrder = async (req, res) => {
  console.log('--- Razorpay order creation endpoint hit ---');
  console.log('Request body:', req.body);
  try {
    // Initialize Razorpay within the function for better error handling
    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
    
    console.log('Razorpay keys:', {
      key_id: process.env.RAZORPAY_KEY_ID ? 'Present' : 'Missing',
      key_secret: process.env.RAZORPAY_KEY_SECRET ? 'Present' : 'Missing'
    });

    const { amount, currency = 'INR', receipt } = req.body;
    console.log('Parsed values - amount:', amount, 'currency:', currency, 'receipt:', receipt);
    if (!amount || !receipt) {
      console.error('Missing amount or receipt');
      return res.status(400).json({ success: false, error: 'Amount and receipt are required' });
    }
    const options = {
      amount: amount * 100, // Razorpay expects amount in paise
      currency,
      receipt,
      payment_capture: 1,
    };
    console.log('Creating Razorpay order with options:', options);
    const order = await razorpay.orders.create(options);
    console.log('Razorpay order created successfully:', order);
    res.json({ success: true, order });
  } catch (error) {
    console.error('Razorpay order creation error:', error);
    console.error('Error details:', error.message, error.stack);
    res.status(500).json({ success: false, error: error.message || 'Unknown error' });
  }
};

exports.createRazorpayCheckoutUrl = async (req, res) => {
  console.log('--- Razorpay checkout URL creation endpoint hit ---');
  console.log('Request body:', req.body);
  try {
    const { orderId, amount, currency = 'INR', receipt, customerName, customerEmail, customerPhone, bookingData } = req.body;
    
    if (!orderId || !amount || !receipt) {
      return res.status(400).json({ success: false, error: 'Order ID, amount and receipt are required' });
    }

    // Create hosted checkout page URL
    // Pass all required params to the HTML page as query params
    const params = new URLSearchParams({
      order_id: orderId,
      amount: (amount * 100).toString(),
      key_id: process.env.RAZORPAY_KEY_ID,
      receipt: receipt,
      customer_name: customerName || '',
      customer_email: customerEmail || '',
      customer_phone: customerPhone || ''
    });
    
    // Add booking data if provided
    if (bookingData) {
      params.append('booking_data', encodeURIComponent(bookingData));
    }
    const checkoutUrl = `${process.env.BACKEND_BASE_URL || ''}/razorpay-checkout?${params.toString()}`;
    console.log('Generated hosted checkout URL:', checkoutUrl);
    res.json({ success: true, checkoutUrl });
  } catch (error) {
    console.error('Razorpay checkout URL creation error:', error);
    res.status(500).json({ success: false, error: error.message || 'Unknown error' });
  }
};

exports.verifyPayment = async (req, res) => {
  console.log('--- Payment verification endpoint hit ---');
  console.log('Request body:', req.body);
  console.log('Booking data received:', req.body.bookingData);
  try {
    const crypto = require('crypto');
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature, receipt, bookingData } = req.body;
    
    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
      return res.status(400).json({ success: false, error: 'Missing payment verification data' });
    }

    // Verify signature
    const body = razorpay_order_id + "|" + razorpay_payment_id;
    const expectedSignature = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
                                   .update(body.toString())
                                   .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      console.error('Payment signature verification failed');
      return res.status(400).json({ success: false, error: 'Payment verification failed' });
    }

    console.log('Payment signature verified successfully');

    // If booking data is provided, create the booking
    if (bookingData) {
      console.log('Received booking data for creation:', bookingData);
      let parsedBookingData;
      
      try {
        // Parse booking data if it's a string
        if (typeof bookingData === 'string') {
          parsedBookingData = JSON.parse(bookingData);
        } else {
          parsedBookingData = bookingData;
        }
        
        console.log('Parsed booking data:', parsedBookingData);
        
        // Check if booking already exists to prevent duplicate creation
        const Booking = require('../models/Booking');
        const HomeVisitBooking = require('../models/HomeVisitBooking');
        const OnlineBooking = require('../models/OnlineBooking');
        
        // Try to find existing booking based on booking type
        let existingBooking = null;
        let BookingModel = Booking;
        
        if (parsedBookingData.bookingType === 'home_visit') {
          BookingModel = HomeVisitBooking;
          existingBooking = await HomeVisitBooking.findOne({
            patientPhone: parsedBookingData.patientPhone,
            physioPhone: parsedBookingData.physioPhone,
            date: parsedBookingData.date,
            time: parsedBookingData.time,
          });
        } else if (parsedBookingData.bookingType === 'online_consultation') {
          console.log('🔍 Searching for existing OnlineBooking with:', {
            patientPhone: parsedBookingData.patientPhone,
            physioId: parsedBookingData.physioId,
            bookingDate: parsedBookingData.bookingDate || parsedBookingData.date,
            timeSlot: parsedBookingData.timeSlot || parsedBookingData.time,
          });
          BookingModel = OnlineBooking;
          existingBooking = await OnlineBooking.findOne({
            patientPhone: parsedBookingData.patientPhone,
            physioId: parsedBookingData.physioId,
            bookingDate: parsedBookingData.bookingDate || parsedBookingData.date,
            timeSlot: parsedBookingData.timeSlot || parsedBookingData.time, // IMPORTANT: Include timeSlot to prevent updating wrong booking
          });
          console.log('OnlineBooking found:', existingBooking ? existingBooking._id : 'NOT FOUND');
        } else {
          existingBooking = await Booking.findOne({
            patientPhone: parsedBookingData.patientPhone,
            physioPhone: parsedBookingData.physioPhone,
            date: parsedBookingData.date,
            time: parsedBookingData.time,
          });
        }

        let booking;
        if (existingBooking) {
          console.log('Booking already exists for this payment. Updating existing booking:', existingBooking._id);
          // Update existing booking with payment information
          existingBooking.paymentMethod = 'online';
          existingBooking.paymentStatus = 'paid';
          existingBooking.paymentId = razorpay_payment_id;
          existingBooking.razorpayPaymentId = razorpay_payment_id;
          existingBooking.razorpayOrderId = razorpay_order_id;
          existingBooking.razorpaySignature = razorpay_signature;
          existingBooking.status = 'confirmed'; // Mark as confirmed once payment is done
          
          // For OnlineBooking, ensure timeSlot is set from time field if needed
          if (parsedBookingData.bookingType === 'online_consultation' && parsedBookingData.time && !existingBooking.timeSlot) {
            existingBooking.timeSlot = parsedBookingData.time;
          }
          
          await existingBooking.save();
          booking = existingBooking;
          console.log('✅ Existing booking updated with payment info');
        } else {
          console.log('Creating new booking of type:', parsedBookingData.bookingType);
          // Map phoneNumber to patientPhone if needed and ensure charges field is set
          const bookingDataToCreate = {
            ...parsedBookingData,
            patientPhone: parsedBookingData.patientPhone || parsedBookingData.phoneNumber,
            charges: parsedBookingData.charges || parsedBookingData.totalAmount || 0,
            paymentMethod: 'online',
            paymentStatus: 'paid',
            paymentId: razorpay_payment_id,
            razorpayPaymentId: razorpay_payment_id,
            razorpayOrderId: razorpay_order_id,
            razorpaySignature: razorpay_signature,
          };
          
          // For OnlineBooking model, map 'time' to 'timeSlot' if not already present
          if (parsedBookingData.bookingType === 'online_consultation' && parsedBookingData.time && !parsedBookingData.timeSlot) {
            bookingDataToCreate.timeSlot = parsedBookingData.time;
          }
          
          booking = new BookingModel(bookingDataToCreate);
          await booking.save();
        }

        console.log('Booking created/updated with payment ID:', razorpay_payment_id);
        console.log('✅ Saved booking details:', {
          _id: booking._id,
          physioId: booking.physioId,
          physioPhone: booking.physioPhone,
          physioName: booking.physioName,
          patientPhone: booking.patientPhone,
          bookingDate: booking.bookingDate,
          status: booking.status,
          paymentStatus: booking.paymentStatus
        });

        // Generate bill after successful payment
        let billNumber = null;
        let billId = null;
        let billUrl = null;
        
        try {
          console.log('📄 Creating Bill document for booking:', booking._id);
          console.log('   Booking Type:', booking.bookingType || 'consultation');
          
          // Extract amount - handle different field names
          const chargeAmount = booking.charges || booking.totalAmount || booking.estimatedAmount || booking.consultationFee || 0;
          console.log('   Charges: ₹' + chargeAmount);
          
          const Razorpay = require('razorpay');
          
          const billRazorpay = new Razorpay({
            key_id: process.env.RAZORPAY_KEY_ID,
            key_secret: process.env.RAZORPAY_KEY_SECRET,
          });

          const patient = await Patient.findOne({ phoneNumber: booking.patientPhone });
          const physio = await Physiotherapist.findOne({
            phoneNumber: booking.physioPhone,
          });

          const invoiceDate = new Date().toISOString().split('T')[0];
          const TAX_RATE = 0.18;
          const subtotal = chargeAmount;
          const taxAmount = Math.round(subtotal * TAX_RATE * 100) / 100;
          const totalAmount = subtotal + taxAmount;

          console.log('📊 Bill Calculation:');
          console.log('   Subtotal: ₹' + subtotal);
          console.log('   Tax (18%): ₹' + taxAmount);
          console.log('   Total: ₹' + totalAmount);

          // Create invoice using Razorpay API
          let invoice = null;
          try {
            // Extract appointment details - handle different field names
            const appointmentDate = booking.date || booking.bookingDate || new Date();
            const appointmentTime = booking.time || booking.timeSlot || 'N/A';
            const duration = booking.duration || 30;
            
            invoice = await billRazorpay.invoices.create({
              customer_notify: 1,
              type: 'invoice',
              date: Math.floor(new Date(invoiceDate).getTime() / 1000),
              expire_by: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
              customer: {
                name: patient?.fullName || 'Patient',
                email: patient?.email || 'patient@physiophy.com',
                contact: booking.patientPhone,
              },
              line_items: [
                {
                  item_id: `item_${Date.now()}`,
                  name: `Physiotherapy Session - ${booking.serviceType || 'Consultation'}`,
                  description: `Session on ${appointmentDate} at ${appointmentTime} for ${duration} minute(s)`,
                  amount: Math.round(subtotal * 100),
                  currency: 'INR',
                  quantity: 1,
                  tax_id: 'tax_18_GST',
                },
              ],
              sms_notify: 1,
              email_notify: 1,
              receipt: `receipt_${booking._id}`,
              description: `Invoice for appointment with ${physio?.fullName || 'Physiotherapist'}`,
            });
            console.log('✅ Razorpay invoice created:', invoice.id);
          } catch (razorpayError) {
            console.warn('⚠️  Razorpay invoice creation failed, creating bill without Razorpay:', razorpayError.message);
          }

          // Create Bill document with unique billNumber
          billNumber = `INV-${Date.now()}-${Math.random()
            .toString(36)
            .substr(2, 9)
            .toUpperCase()}-${booking._id.toString().slice(-6).toUpperCase()}`;

          console.log('🔢 Generating Bill Number:', billNumber);

          // Extract fields with fallbacks for different booking types
          const appointmentDate = booking.date || (booking.bookingDate ? booking.bookingDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
          const appointmentTime = booking.time || booking.timeSlot || 'N/A';
          const serviceType = booking.serviceType || booking.bookingType || 'consultation';

          const bill = new Bill({
            bookingId: booking._id,
            billNumber: billNumber,
            billId: invoice?.id || null,
            patientPhone: booking.patientPhone,
            patientName: patient?.fullName || booking.patientName || 'Patient',
            patientEmail: patient?.email || null,
            physioPhone: booking.physioPhone,
            physioName: physio?.fullName || booking.physioName || 'Physiotherapist',
            physioId: physio?._id || null,
            appointmentDate: appointmentDate,
            appointmentTime: appointmentTime,
            serviceType: serviceType,
            duration: booking.duration || 30,
            problemDescription: booking.problemDescription || '',
            amount: subtotal,
            tax: taxAmount,
            taxRate: 18,
            totalAmount: totalAmount,
            currency: 'INR',
            packageType: booking.packageType || 'perConsultation',
            numberOfSessions: booking.numberOfSessions || 1,
            paymentMethod: 'online',
            paymentStatus: 'done',
            paymentId: razorpay_payment_id,
            razorpayOrderId: razorpay_order_id,
            razorpayPaymentId: razorpay_payment_id,
            status: 'issued',
            invoiceNumber: invoice?.id || billNumber, // Use billNumber as fallback instead of null
            invoiceDate: invoiceDate,
            billUrl: invoice?.short_url || (invoice?.id ? `https://rzp.io/${invoice.id}` : null),
            billData: {
              invoiceNumber: invoice?.id || billNumber,
              invoiceDate: invoiceDate,
              paymentMethod: 'online',
              description: `Physiotherapy Session - ${serviceType}`,
              subtotal: subtotal,
              taxAmount: taxAmount,
              totalAmount: totalAmount,
            },
            issuedAt: new Date(),
          });

          console.log('📝 Attempting to save Bill document...');
          await bill.save();
          console.log('✅ Bill document created and saved successfully to Bill collection');
          console.log('📄 Bill Details:');
          console.log('   Collection: Bill');
          console.log('   Bill ID (DB): ' + bill._id);
          console.log('   Bill Number: ' + bill.billNumber);
          console.log('   Patient Phone: ' + bill.patientPhone);
          console.log('   Service Type: ' + bill.serviceType);
          console.log('   Amount: ₹' + bill.amount);
          console.log('   Total Amount (with GST): ₹' + bill.totalAmount);
          console.log('   Payment Status: ' + bill.paymentStatus);
          console.log('   Bill URL: ' + (bill.billUrl || 'Not available'));

          // Store bill info in outer variables for booking update
          billId = invoice?.id || bill._id.toString();
          billUrl = bill.billUrl;
          
          // Also store in booking for backward compatibility
          booking.billId = billId;
          booking.billNumber = billNumber;
          booking.billUrl = billUrl;
          booking.billGeneratedAt = new Date();
          booking.billData = bill.billData;
          await booking.save();
          
          console.log('✅ Bill information also stored in booking document for backward compatibility');
        } catch (billError) {
          console.error('❌ Error creating bill document:', billError.message || billError);
          console.error('❌ Full error details:', billError);
          // Continue with booking creation even if bill generation fails
        }

        // For home visit bookings, use physioPhone instead of doctorPhone
        const physioPhone = parsedBookingData.physioPhone || parsedBookingData.doctorPhone;
        const patientPhone = parsedBookingData.patientPhone;

        // Automatically add patient to physio/doctor's referredPatients if not already present
        if (physioPhone && patientPhone) {
          const Physiotherapist = require('../models/Physiotherapist');
          const Patient = require('../models/Patient');
          
          const physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });
          const patient = await Patient.findOne({ phoneNumber: patientPhone });
          
          if (physio && patient) {
            if (!physio.referredPatients || !physio.referredPatients.map(id => id.toString()).includes(patient._id.toString())) {
              if (!physio.referredPatients) {
                physio.referredPatients = [];
              }
              physio.referredPatients.push(patient._id);
              await physio.save();
              console.log(`Patient ${patient._id} added to physio ${physio._id}'s referredPatients.`);
            }
          }
        }

        // Send notifications
        try {
          const NotificationService = require('../services/notificationService');
          await NotificationService.sendAppointmentConfirmation(booking);
          await NotificationService.sendPaymentConfirmation(booking);
          await NotificationService.sendAppointmentReminder(booking, 24);
        } catch (notificationError) {
          console.error('Error sending notifications after payment:', notificationError);
        }

        res.json({ success: true, message: 'Payment verified and booking created', bookingId: booking._id });
      } catch (parseError) {
        console.error('Error parsing booking data:', parseError);
        res.status(400).json({ success: false, error: 'Invalid booking data format' });
      }
    } else {
      res.json({ success: true, message: 'Payment verified successfully' });
    }
  } catch (error) {
    console.error('Payment verification error:', error);
    res.status(500).json({ success: false, error: error.message || 'Unknown error' });
  }
};
