const Razorpay = require('razorpay');
const crypto = require('crypto');
const Booking = require('../models/Booking');
const Bill = require('../models/Bill');
const Patient = require('../models/Patient');
const Physiotherapist = require('../models/Physiotherapist');
require('dotenv').config();

// Initialize Razorpay
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

/**
 * Generate bill using Razorpay Invoice API
 * Called after successful payment
 */
exports.generateBill = async (req, res) => {
  try {
    const { bookingId, paymentId } = req.body;

    if (!bookingId || !paymentId) {
      return res.status(400).json({
        success: false,
        error: 'Booking ID and Payment ID are required',
      });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: 'Booking not found',
      });
    }

    // Check if bill already exists
    if (booking.billId) {
      return res.status(400).json({
        success: false,
        error: 'Bill already generated for this booking',
      });
    }

    // Fetch patient details
    const patient = await Patient.findOne({ phoneNumber: booking.patientPhone });
    const physiotherapist = await Physiotherapist.findOne({
      phoneNumber: booking.physioPhone,
    });

    // Generate invoice number
    const billNumber = `INV-${Date.now()}-${Math.random()
      .toString(36)
      .substr(2, 9)
      .toUpperCase()}`;
    const invoiceDate = new Date().toISOString().split('T')[0];

    // Calculate tax (18% GST for India)
    const TAX_RATE = 0.18;
    const subtotal = booking.charges;
    const taxAmount = Math.round(subtotal * TAX_RATE * 100) / 100;
    const totalAmount = subtotal + taxAmount;

    // Prepare invoice data for Razorpay
    const invoiceData = {
      customer_details: {
        name: patient?.fullName || 'Patient',
        email: patient?.email || 'patient@physiophy.com',
        contact_email: patient?.email || 'patient@physiophy.com',
      },
      invoices: [
        {
          date: Math.floor(new Date(invoiceDate).getTime() / 1000),
          line_items: [
            {
              name: `Physiotherapy Session - ${booking.serviceType}`,
              description: `Session on ${booking.date} at ${booking.time} for ${booking.duration} hour(s) with ${
                physiotherapist?.fullName || 'Physiotherapist'
              }`,
              amount: Math.round(subtotal * 100),
              quantity: 1,
              tax_id: 'tax_id_18', // 18% GST
            },
          ],
          total: Math.round(totalAmount * 100),
        },
      ],
    };

    // Create invoice using Razorpay API
    const invoice = await razorpay.invoices.create({
      customer_notify: 1,
      type: 'invoice',
      date: Math.floor(new Date(invoiceDate).getTime() / 1000),
      expire_by: Math.floor(new Date(invoiceDate).getTime() / 1000) + 30 * 24 * 60 * 60,
      customer: {
        name: patient?.fullName || 'Patient',
        email: patient?.email || 'patient@physiophy.com',
        contact: booking.patientPhone,
      },
      line_items: [
        {
          item_id: `item_${Date.now()}`,
          name: `Physiotherapy Session - ${booking.serviceType}`,
          description: `Session on ${booking.date} at ${booking.time} for ${booking.duration} hour(s)`,
          amount: Math.round(subtotal * 100),
          currency: 'INR',
          quantity: 1,
          tax_id: 'tax_18_GST',
        },
      ],
      expire_by: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
      sms_notify: 1,
      email_notify: 1,
      receipt: `receipt_${bookingId}`,
      description: `Invoice for appointment with ${physiotherapist?.fullName || 'Physiotherapist'}`,
    });

    // Update booking with bill information
    booking.billId = invoice.id;
    booking.billNumber = billNumber;
    booking.billUrl = invoice.short_url || `https://rzp.io/${invoice.id}`;
    booking.billGeneratedAt = new Date();
    booking.billData = {
      invoiceNumber: invoice.id,
      invoiceDate: invoiceDate,
      paymentMethod: booking.paymentMethod,
      description: `Physiotherapy Session - ${booking.serviceType}`,
      subtotal: subtotal,
      taxAmount: taxAmount,
      totalAmount: totalAmount,
    };

    await booking.save();

    res.json({
      success: true,
      message: 'Bill generated successfully',
      bill: {
        id: invoice.id,
        billNumber: billNumber,
        url: invoice.short_url || `https://rzp.io/${invoice.id}`,
        amount: totalAmount,
        generatedAt: booking.billGeneratedAt,
      },
    });
  } catch (error) {
    console.error('Error generating bill:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to generate bill',
    });
  }
};

/**
 * Fetch bill details for a specific booking
 */
exports.getBillDetails = async (req, res) => {
  try {
    const { bookingId } = req.params;

    console.log('📥 getBillDetails called with bookingId:', bookingId);
    console.log('   Type:', typeof bookingId);

    // First, try to find in Bill collection (if bills are stored separately)
    let billDoc = await Bill.findOne({ bookingId: bookingId });
    console.log('   Bill document found:', !!billDoc);

    // If not in Bill collection, try Booking collection
    let booking = null;
    if (!billDoc) {
      booking = await Booking.findById(bookingId);
      console.log('   Booking found:', !!booking);
      
      if (!booking) {
        console.error('   ❌ Neither Bill nor Booking found in database');
        // Try to find by alternative query if direct ID doesn't work
        const alternativeBooking = await Booking.findOne({ _id: bookingId });
        console.log('   Alternative search result:', !!alternativeBooking);
        
        if (!alternativeBooking) {
          return res.status(404).json({
            success: false,
            error: 'Booking not found',
          });
        }
        booking = alternativeBooking;
      }
    }

    // Use Bill document data if available, otherwise use Booking data
    const billData = billDoc || booking;
    console.log('   Using data from:', billDoc ? 'Bill collection' : 'Booking collection');
    console.log('   Bill/Booking billId:', billData.billId);
    console.log('   Bill/Booking billNumber:', billData.billNumber);
    console.log('   Has billData:', !!billData.billData);

    // Fetch physiotherapist details
    const physiotherapist = await Physiotherapist.findOne({
      phoneNumber: billData.physioPhone,
    });
    const patient = await Patient.findOne({
      phoneNumber: billData.patientPhone,
    });

    // If billId exists, fetch from Razorpay, otherwise use local bill data
    let invoiceData = null;
    if (billData.billId) {
      try {
        invoiceData = await razorpay.invoices.fetch(billData.billId);
      } catch (error) {
        console.warn('   ⚠️ Failed to fetch Razorpay invoice:', error.message);
      }
    }

    res.json({
      success: true,
      bill: {
        id: billData.billId,
        billNumber: billData.billNumber,
        url: billData.billUrl,
        invoiceData: invoiceData,
        bookingData: {
          date: billData.appointmentDate || billData.date,
          time: billData.appointmentTime || billData.time,
          duration: billData.duration,
          serviceType: billData.serviceType,
          charges: billData.amount || billData.charges,
        },
        patientDetails: {
          name: patient?.fullName || billData.patientName || 'Patient',
          phone: patient?.phoneNumber || billData.patientPhone,
          email: patient?.email || billData.patientEmail,
        },
        physiotherapistDetails: {
          name: physiotherapist?.fullName || billData.physioName || 'Physiotherapist',
          phone: physiotherapist?.phoneNumber || billData.physioPhone,
          email: physiotherapist?.email,
        },
        billData: billData.billData,
        generatedAt: billData.generatedAt || billData.billGeneratedAt || billData.issuedAt,
        paymentStatus: billData.paymentStatus,
        status: billData.status,
        totalAmount: billData.billData?.totalAmount || billData.totalAmount || billData.charges,
      },
    });
  } catch (error) {
    console.error('Error fetching bill details:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch bill details',
    });
  }
};

/**
 * Get all bills for a patient
 */
exports.getPatientBills = async (req, res) => {
  try {
    const { phoneNumber } = req.params;
    const { page = 1, limit = 10, status } = req.query;

    const skip = (page - 1) * limit;

    // First, try to get bills from Bill collection
    let billsFromBillCollection = await Bill.find({ patientPhone: phoneNumber })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    console.log('📋 Bills from Bill collection:', billsFromBillCollection.length);

    // If bills exist in Bill collection, use them
    if (billsFromBillCollection.length > 0) {
      // Apply status filter if provided
      if (status && status !== 'list' && status !== 'all') {
        if (status === 'completed') {
          billsFromBillCollection = billsFromBillCollection.filter(
            bill => bill.status === 'completed' || bill.paymentStatus === 'done'
          );
        } else if (status === 'pending') {
          billsFromBillCollection = billsFromBillCollection.filter(
            bill => bill.status === 'pending' || bill.paymentStatus === 'pending'
          );
        } else {
          billsFromBillCollection = billsFromBillCollection.filter(
            bill => bill.status === status
          );
        }
      }

      const totalBills = await Bill.countDocuments({ patientPhone: phoneNumber });

      // Get physiotherapist details for each bill
      const billsWithDetails = await Promise.all(
        billsFromBillCollection.map(async (bill) => {
          console.log('Processing bill:', {
            billNumber: bill.billNumber,
            physioPhone: bill.physioPhone,
            physioName: bill.physioName,
            physioId: bill.physioId,
          });
          
          // Try lookup by phoneNumber first, then by ID
          let physio = await Physiotherapist.findOne({
            phoneNumber: bill.physioPhone,
          });
          
          // If not found by phone, try by ID
          if (!physio && bill.physioId) {
            physio = await Physiotherapist.findById(bill.physioId);
          }
          
          console.log('Found physio:', physio ? { id: physio._id, fullName: physio.fullName } : 'NOT FOUND');
          
          return {
            id: bill._id,
            billId: bill.billId,
            billNumber: bill.billNumber,
            billUrl: bill.billUrl,
            bookingId: bill.bookingId,
            date: bill.appointmentDate,
            time: bill.appointmentTime,
            serviceType: bill.serviceType,
            charges: bill.amount,  // Base amount without GST
            amount: bill.amount,   // Base amount without GST (display this)
            taxAmount: bill.tax || 0,
            totalAmount: bill.totalAmount,  // Total with GST (for reference only)
            status: bill.status,
            paymentStatus: bill.paymentStatus,
            physiotherapistName: physio?.fullName || bill.physioName || 'Physiotherapist',
            physioName: physio?.fullName || bill.physioName || 'Physiotherapist',
            generatedAt: bill.generatedAt || bill.issuedAt || bill.createdAt,
          };
        })
      );

      console.log('📊 Bills to send to frontend:', {
        timestamp: new Date().toISOString(),
        count: billsWithDetails.length,
        first_bill: billsWithDetails[0] ? {
          billNumber: billsWithDetails[0].billNumber,
          physiotherapistName: billsWithDetails[0].physiotherapistName,
          physioName: billsWithDetails[0].physioName,
          amount: billsWithDetails[0].amount,
        } : 'NO BILLS',
      });

      return res.json({
        success: true,
        bills: billsWithDetails,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: totalBills,
          pages: Math.ceil(totalBills / limit),
        },
      });
    }

    // Fallback to Booking collection if no bills in Bill collection
    let query = { patientPhone: phoneNumber, billId: { $ne: null } };

    // Filter by status if provided
    if (status && status !== 'list' && status !== 'all') {
      if (status === 'completed') {
        query.$or = [
          { status: 'completed' },
          { paymentStatus: 'done' }
        ];
      } else if (status === 'pending') {
        query.$or = [
          { status: 'pending' },
          { paymentStatus: 'pending' }
        ];
      } else {
        query.status = status;
      }
    }

    console.log('📋 Fallback to Booking collection');
    console.log('   Status filter:', status);
    console.log('   Query:', JSON.stringify(query, null, 2));

    let bills = await Booking.find(query)
      .sort({ billGeneratedAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    console.log('   Found bills in Booking:', bills.length);

    // If no bills in Booking collection, try OnlineBooking collection
    if (bills.length === 0) {
      console.log('📋 Fallback to OnlineBooking collection');
      const OnlineBooking = require('../models/OnlineBooking');
      
      let onlineQuery = { patientPhone: phoneNumber, billNumber: { $ne: null } };
      
      if (status && status !== 'list' && status !== 'all') {
        if (status === 'completed') {
          onlineQuery.$or = [
            { status: 'completed' },
            { paymentStatus: 'done' }
          ];
        } else if (status === 'pending') {
          onlineQuery.$or = [
            { status: 'pending' },
            { paymentStatus: 'pending' }
          ];
        } else {
          onlineQuery.status = status;
        }
      }

      bills = await OnlineBooking.find(onlineQuery)
        .sort({ billGeneratedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit));

      console.log('   Found bills in OnlineBooking:', bills.length);
    }

    let total = await Booking.countDocuments(query);

    // Get physiotherapist details for each bill
    const billsWithDetails = await Promise.all(
      bills.map(async (bill) => {
        console.log('Processing booking bill:', {
          billNumber: bill.billNumber,
          physioPhone: bill.physioPhone,
          physioId: bill.physioId,
          isOnlineBooking: bill.bookingDate ? true : false,
        });
        
        // Try lookup by phoneNumber first, then by ID
        let physio = await Physiotherapist.findOne({
          phoneNumber: bill.physioPhone,
        });
        
        // If not found by phone, try by ID
        if (!physio && bill.physioId) {
          physio = await Physiotherapist.findById(bill.physioId);
        }
        
        console.log('Found physio from booking:', physio ? { id: physio._id, fullName: physio.fullName } : 'NOT FOUND');
        
        // Handle both Booking and OnlineBooking models
        const isOnlineBooking = bill.bookingDate ? true : false;
        
        return {
          id: bill._id,
          billId: bill.billId,
          billNumber: bill.billNumber,
          billUrl: bill.billUrl,
          bookingId: bill._id,
          date: isOnlineBooking ? bill.bookingDate?.toISOString().split('T')[0] : bill.date,
          time: isOnlineBooking ? bill.timeSlot : bill.time,
          serviceType: bill.serviceType || bill.bookingType || 'online_consultation',
          charges: bill.charges || bill.estimatedAmount || bill.consultationFee,
          amount: bill.charges || bill.estimatedAmount || bill.consultationFee,
          taxAmount: bill.billData?.taxAmount || 0,
          totalAmount: bill.billData?.totalAmount || bill.charges || bill.estimatedAmount || bill.consultationFee,
          status: bill.status,
          paymentStatus: bill.paymentStatus,
          physiotherapistName: physio?.fullName || bill.physioName || 'Physiotherapist',
          physioName: physio?.fullName || bill.physioName || 'Physiotherapist',
          generatedAt: bill.billGeneratedAt || bill.createdAt,
        };
      })
    );

    console.log('📊 Booking bills to send to frontend:', {
      timestamp: new Date().toISOString(),
      count: billsWithDetails.length,
      first_bill: billsWithDetails[0] ? {
        billNumber: billsWithDetails[0].billNumber,
        physiotherapistName: billsWithDetails[0].physiotherapistName,
        physioName: billsWithDetails[0].physioName,
        amount: billsWithDetails[0].amount,
      } : 'NO BILLS',
    });

    res.json({
      success: true,
      bills: billsWithDetails,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Error fetching patient bills:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch patient bills',
    });
  }
};

/**
 * Get bill PDF/Download URL
 */
exports.downloadBill = async (req, res) => {
  try {
    const { bookingId } = req.params;

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: 'Booking not found',
      });
    }

    if (!booking.billId) {
      return res.status(404).json({
        success: false,
        error: 'No bill generated for this booking',
      });
    }

    // Fetch invoice from Razorpay
    const invoice = await razorpay.invoices.fetch(booking.billId);

    // Return bill download URL
    res.json({
      success: true,
      downloadUrl: invoice.short_url || `https://rzp.io/${booking.billId}`,
      billNumber: booking.billNumber,
      status: invoice.status,
    });
  } catch (error) {
    console.error('Error downloading bill:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to download bill',
    });
  }
};

/**
 * Resend bill to patient
 */
exports.resendBill = async (req, res) => {
  try {
    const { bookingId } = req.params;

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: 'Booking not found',
      });
    }

    if (!booking.billId) {
      return res.status(404).json({
        success: false,
        error: 'No bill generated for this booking',
      });
    }

    // Send invoice via Razorpay
    const invoice = await razorpay.invoices.send(booking.billId, 'sms');

    res.json({
      success: true,
      message: 'Bill resent successfully to patient',
      invoice: invoice,
    });
  } catch (error) {
    console.error('Error resending bill:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to resend bill',
    });
  }
};

/**
 * Diagnostic endpoint to check patient's bookings and bill generation status
 * Helps debug bill-related issues
 */
exports.diagnosisPatientBookings = async (req, res) => {
  try {
    const { phoneNumber } = req.params;

    console.log(`🔍 Diagnostic check for patient: ${phoneNumber}`);

    // Get all bookings for this patient
    const allBookings = await Booking.find({ patientPhone: phoneNumber })
      .sort({ createdAt: -1 });

    console.log(`📊 Total bookings: ${allBookings.length}`);

    // Get bookings with payment
    const paidBookings = await Booking.find({ 
      patientPhone: phoneNumber,
      paymentStatus: 'done'
    }).sort({ createdAt: -1 });

    console.log(`💳 Paid bookings: ${paidBookings.length}`);

    // Get bookings with bills
    const billBookings = await Booking.find({ 
      patientPhone: phoneNumber,
      billId: { $ne: null }
    }).sort({ billGeneratedAt: -1 });

    console.log(`📄 Bookings with bills: ${billBookings.length}`);

    // Analyze each paid booking
    const analysis = paidBookings.map(booking => ({
      bookingId: booking._id,
      date: booking.date,
      time: booking.time,
      charges: booking.charges,
      paymentStatus: booking.paymentStatus,
      paymentId: booking.paymentId,
      bookingStatus: booking.status,
      billGenerated: !!booking.billId,
      billId: booking.billId || null,
      billNumber: booking.billNumber || null,
      billGeneratedAt: booking.billGeneratedAt || null,
      billData: {
        subtotal: booking.billData?.subtotal || null,
        taxAmount: booking.billData?.taxAmount || null,
        totalAmount: booking.billData?.totalAmount || null,
      },
      hasIssue: !booking.billId ? 'No bill generated' : 'OK'
    }));

    res.json({
      success: true,
      phoneNumber,
      summary: {
        totalBookings: allBookings.length,
        paidBookings: paidBookings.length,
        billsGenerated: billBookings.length,
        billGenerationRate: paidBookings.length > 0 ? `${Math.round((billBookings.length / paidBookings.length) * 100)}%` : 'N/A'
      },
      bookingAnalysis: analysis,
      recommendations: analysis.filter(b => b.hasIssue !== 'OK').length > 0 
        ? 'Some bookings are missing bills. Check server logs during payment verification.'
        : 'All paid bookings have bills generated correctly!'
    });

  } catch (error) {
    console.error('Error in diagnostic check:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to run diagnostic',
    });
  }
};
