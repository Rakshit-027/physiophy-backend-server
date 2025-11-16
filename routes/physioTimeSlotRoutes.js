const express = require('express');
const router = express.Router();
const Physiotherapist = require('../models/Physiotherapist');
const { protect: auth } = require('../middleware/authMiddleware');

// Get time slots for a specific date
router.get('/time-slots', async (req, res) => {
  try {
    const { phoneNumber, date } = req.query;

    if (!phoneNumber || !date) {
      return res.status(400).json({
        success: false,
        message: 'Phone number and date are required',
      });
    }

    console.log('🔍 Fetching time slots for:', { phoneNumber, date });

    // Find the physiotherapist
    const physio = await Physiotherapist.findOne({ phoneNumber });
    if (!physio) {
      console.log('❌ Physiotherapist not found for phone:', phoneNumber);
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    console.log('✅ Physiotherapist found:', physio.firstName, physio.lastName);
    console.log('📋 Total calendar entries:', physio.availabilityCalendar ? physio.availabilityCalendar.length : 0);
    
    if (physio.availabilityCalendar && physio.availabilityCalendar.length > 0) {
      console.log('📅 Sample calendar dates:', physio.availabilityCalendar.slice(0, 3).map(entry => ({
        date: entry.date,
        isoDate: new Date(entry.date).toISOString().split('T')[0],
        available: entry.available,
        isAvailable: entry.isAvailable,
        slotsCount: entry.timeSlots ? entry.timeSlots.length : 0
      })));
    }

    // Find time slots for the specific date
    const calendarEntry = physio.availabilityCalendar.find(
      (slot) => slot.date && new Date(slot.date).toISOString().split('T')[0] === date
    );

    if (!calendarEntry) {
      console.log('⚠️ No calendar entry found for date:', date);
      return res.status(200).json({
        success: true,
        message: 'No time slots available for this date',
        data: [],
      });
    }

    console.log('📅 Calendar entry found:', calendarEntry);

    // Check if the physiotherapist is available on this date
    const isPhysioAvailable = calendarEntry.isAvailable !== false && calendarEntry.available !== false;

    // Format the time slots for frontend
    let formattedSlots = [];

    // If timeSlots array exists with time slot strings
    if (calendarEntry.timeSlots && Array.isArray(calendarEntry.timeSlots) && calendarEntry.timeSlots.length > 0) {
      formattedSlots = calendarEntry.timeSlots.map((slotString) => {
        // Parse slot string if it's in format "09:00 AM - 10:00 AM"
        if (slotString.includes(' - ')) {
          const [startTime, endTime] = slotString.split(' - ');
          return {
            startTime: startTime.trim(),
            endTime: endTime.trim(),
            isAvailable: isPhysioAvailable,
            date: calendarEntry.date,
          };
        }
        // Otherwise return as is with the full slot string
        return {
          startTime: slotString,
          endTime: slotString,
          isAvailable: isPhysioAvailable,
          date: calendarEntry.date,
        };
      });
    }
    // If individual startTime and endTime exist
    else if (calendarEntry.startTime && calendarEntry.endTime) {
      formattedSlots = [{
        startTime: calendarEntry.startTime,
        endTime: calendarEntry.endTime,
        isAvailable: isPhysioAvailable,
        date: calendarEntry.date,
      }];
    }

    console.log('✅ Formatted slots count:', formattedSlots.length);
    console.log('✅ Formatted slots:', JSON.stringify(formattedSlots, null, 2));

    res.status(200).json({
      success: true,
      message: 'Time slots fetched successfully',
      data: formattedSlots,
    });
  } catch (error) {
    console.error('Error fetching time slots:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching time slots',
      error: error.message,
    });
  }
});

// Create a new time slot
router.post('/time-slots', async (req, res) => {
  try {
    const { phoneNumber, date, startTime, endTime, isAvailable, maxPatients } = req.body;

    console.log('Received POST request body:', req.body);
    console.log('Extracted values:', { phoneNumber, date, startTime, endTime, isAvailable, maxPatients });

    if (!phoneNumber || !date || !startTime || !endTime) {
      console.log('Validation failed - missing fields:', {
        phoneNumber: !phoneNumber ? 'missing' : 'present',
        date: !date ? 'missing' : 'present',
        startTime: !startTime ? 'missing' : 'present',
        endTime: !endTime ? 'missing' : 'present',
      });
      return res.status(400).json({
        success: false,
        message: 'Phone number, date, start time, and end time are required',
      });
    }

    console.log('Creating time slot:', { phoneNumber, date, startTime, endTime });

    // Find the physiotherapist
    const physio = await Physiotherapist.findOne({ phoneNumber });
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Check for package booking conflicts on this date/time
    const HomeVisitBooking = require('../models/HomeVisitBooking');
    const OnlineBooking = require('../models/OnlineBooking');
    
    const packageBooking = await HomeVisitBooking.findOne({
      physioPhone: phoneNumber,
      bookingDate: new Date(date),
      timeSlot: startTime,
      status: { $in: ['pending', 'confirmed'] },
      packageType: { $in: ['sevenDays', 'fourteenDays', 'twentyFiveDays'] },
    });

    if (packageBooking) {
      console.log('⚠️ Package booking conflict detected:', {
        packageType: packageBooking.packageType,
        patientName: packageBooking.patientName,
        timeSlot: packageBooking.timeSlot,
        isChild: !!packageBooking.parentPackageBookingId
      });
      
      return res.status(400).json({
        success: false,
        message: `This time slot is reserved for a ${packageBooking.packageType} package booking for ${packageBooking.patientName}. Package bookings cannot be overridden.`,
      });
    }

    // Also check online consultations for package bookings
    const onlinePackageBooking = await OnlineBooking.findOne({
      physioPhone: phoneNumber,
      bookingDate: new Date(date),
      timeSlot: startTime,
      status: { $in: ['pending', 'confirmed'] },
      packageType: { $in: ['sevenDays', 'fourteenDays', 'twentyFiveDays'] },
    });

    if (onlinePackageBooking) {
      console.log('⚠️ Online package booking conflict detected:', {
        packageType: onlinePackageBooking.packageType,
        patientName: onlinePackageBooking.patientName,
        timeSlot: onlinePackageBooking.timeSlot,
      });
      
      return res.status(400).json({
        success: false,
        message: `This time slot is reserved for a ${onlinePackageBooking.packageType} online package booking for ${onlinePackageBooking.patientName}. Package bookings cannot be overridden.`,
      });
    }

    // Check if a calendar entry already exists for this date
    const existingEntryIndex = physio.availabilityCalendar.findIndex(
      (entry) => entry.date && new Date(entry.date).toISOString().split('T')[0] === date
    );

    const timeSlotString = `${startTime} - ${endTime}`;

    if (existingEntryIndex !== -1) {
      // Entry exists - add time slot to existing entry
      console.log('📅 Found existing calendar entry for date:', date);
      
      const existingEntry = physio.availabilityCalendar[existingEntryIndex];
      
      // Check if this exact time slot already exists
      if (existingEntry.timeSlots && existingEntry.timeSlots.includes(timeSlotString)) {
        return res.status(400).json({
          success: false,
          message: 'This time slot already exists for the selected date',
        });
      }

      // Add to timeSlots array
      if (!existingEntry.timeSlots) {
        existingEntry.timeSlots = [];
      }
      existingEntry.timeSlots.push(timeSlotString);
      
      // Update availability if needed
      if (isAvailable !== undefined) {
        existingEntry.isAvailable = isAvailable;
        existingEntry.available = isAvailable;
      }

      console.log('✅ Added time slot to existing entry. Total slots:', existingEntry.timeSlots.length);
    } else {
      // No entry exists - create new calendar entry
      console.log('📅 Creating new calendar entry for date:', date);
      
      const newSlot = {
        date: new Date(date),
        available: isAvailable !== false,
        timeSlots: [timeSlotString],
        startTime,
        endTime,
        isAvailable: isAvailable !== false,
        maxPatients: maxPatients || 1,
      };

      physio.availabilityCalendar.push(newSlot);
      console.log('✅ Created new calendar entry');
    }

    await physio.save();

    res.status(201).json({
      success: true,
      message: 'Time slot created successfully',
      data: {
        date,
        timeSlot: timeSlotString,
        isAvailable: isAvailable !== false,
      },
    });
  } catch (error) {
    console.error('Error creating time slot:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating time slot',
      error: error.message,
    });
  }
});

// Update a time slot
router.put('/time-slots/:slotId', async (req, res) => {
  try {
    const { slotId } = req.params;
    const { phoneNumber, date, startTime, endTime, isAvailable, maxPatients } = req.body;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required',
      });
    }

    console.log('Updating time slot:', slotId);

    // Find the physiotherapist
    const physio = await Physiotherapist.findOne({ phoneNumber });
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Find and update the slot
    const slotIndex = physio.availabilityCalendar.findIndex(
      (slot) => slot._id && slot._id.toString() === slotId
    );

    if (slotIndex === -1) {
      return res.status(404).json({
        success: false,
        message: 'Time slot not found',
      });
    }

    // Update the slot
    physio.availabilityCalendar[slotIndex] = {
      ...physio.availabilityCalendar[slotIndex],
      date: date ? new Date(date) : physio.availabilityCalendar[slotIndex].date,
      startTime: startTime || physio.availabilityCalendar[slotIndex].startTime,
      endTime: endTime || physio.availabilityCalendar[slotIndex].endTime,
      isAvailable: isAvailable !== undefined ? isAvailable : physio.availabilityCalendar[slotIndex].isAvailable,
      available: isAvailable !== undefined ? isAvailable : physio.availabilityCalendar[slotIndex].available,
      maxPatients: maxPatients || physio.availabilityCalendar[slotIndex].maxPatients,
      timeSlots: [`${startTime || physio.availabilityCalendar[slotIndex].startTime} - ${endTime || physio.availabilityCalendar[slotIndex].endTime}`],
    };

    await physio.save();

    res.status(200).json({
      success: true,
      message: 'Time slot updated successfully',
      data: physio.availabilityCalendar[slotIndex],
    });
  } catch (error) {
    console.error('Error updating time slot:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating time slot',
      error: error.message,
    });
  }
});

// Delete a time slot
router.delete('/time-slots/:slotId', async (req, res) => {
  try {
    const { slotId } = req.params;
    const { phoneNumber } = req.query;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required',
      });
    }

    console.log('Deleting time slot:', slotId);

    // Find the physiotherapist
    const physio = await Physiotherapist.findOne({ phoneNumber });
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Filter out the slot to delete
    physio.availabilityCalendar = physio.availabilityCalendar.filter(
      (slot) => !slot._id || slot._id.toString() !== slotId
    );

    await physio.save();

    res.status(200).json({
      success: true,
      message: 'Time slot deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting time slot:', error);
    res.status(500).json({
      success: false,
      message: 'Error deleting time slot',
      error: error.message,
    });
  }
});

// Get all time slots for a physiotherapist (all dates)
router.get('/time-slots-all', async (req, res) => {
  try {
    const { phoneNumber } = req.query;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required',
      });
    }

    console.log('Fetching all time slots for:', phoneNumber);

    const physio = await Physiotherapist.findOne({ phoneNumber });
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'All time slots fetched successfully',
      data: physio.availabilityCalendar,
    });
  } catch (error) {
    console.error('Error fetching all time slots:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching time slots',
      error: error.message,
    });
  }
});

module.exports = router;
