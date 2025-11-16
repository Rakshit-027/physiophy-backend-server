const Notification = require('../models/Notification');
const Booking = require('../models/Booking');
const Patient = require('../models/Patient');
const Physiotherapist = require('../models/Physiotherapist');
const pushNotificationService = require('./pushNotificationService');

class NotificationService {
  
  // Helper function to normalize booking data across different booking types
  static getBookingFields(booking) {
    return {
      amount: booking.charges || booking.totalAmount || booking.amount || booking.estimatedAmount || booking.consultationFee || 'N/A',
      date: booking.date || booking.bookingDate || (booking.createdAt ? new Date(booking.createdAt).toLocaleDateString() : 'N/A'),
      time: booking.time || booking.timeSlot || 'N/A'
    };
  }
  
  // Create a new notification
  static async createNotification({
    recipientPhone,
    recipientType,
    type,
    title,
    message,
    relatedId = null,
    relatedType = 'general',
    priority = 'medium',
    scheduledFor = null,
    channels = { push: true, sms: false, email: false },
    metadata = {}
  }) {
    try {
      // Validate required fields
      if (!recipientPhone) {
        console.warn('Notification creation skipped: Phone number not provided');
        console.warn('Notification details:', { recipientType, type, title, message });
        return null; // Return null instead of throwing error
      }
      
      if (!recipientType) {
        console.warn('Notification creation skipped: Recipient type not provided');
        return null;
      }
      
      if (!type || !title || !message) {
        console.warn('Notification creation skipped: Missing required fields', { type, title, message });
        return null;
      }

      console.log(`Creating notification for ${recipientPhone} (${recipientType}): ${title}`);

      const notification = new Notification({
        recipientPhone,
        recipientType,
        type,
        title,
        message,
        relatedId,
        relatedType,
        priority,
        scheduledFor,
        channels,
        metadata,
      });

      await notification.save();
      console.log(`Notification created successfully for ${recipientPhone}: ${title}`);

      // Send push notification if enabled
      if (channels.push) {
        try {
          await this.sendPushNotificationToUser(recipientPhone, recipientType, type, title, message, metadata);
        } catch (pushError) {
          console.error('Error sending push notification:', pushError);
          // Don't fail the entire notification creation if push notification fails
        }
      }

      return notification;
    } catch (error) {
      console.error('Error creating notification:', error);
      throw error;
    }
  }

  // Get notifications for a user
  static async getNotifications(recipientPhone, limit = 50, skip = 0) {
    try {
      const notifications = await Notification.find({ recipientPhone })
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(skip);
      
      return notifications;
    } catch (error) {
      console.error('Error fetching notifications:', error);
      throw error;
    }
  }

  // Mark notification as read
  static async markAsRead(notificationId, recipientPhone) {
    try {
      const result = await Notification.findOneAndUpdate(
        { _id: notificationId, recipientPhone },
        { isRead: true },
        { new: true }
      );
      return result;
    } catch (error) {
      console.error('Error marking notification as read:', error);
      throw error;
    }
  }

  // Mark all notifications as read for a user
  static async markAllAsRead(recipientPhone) {
    try {
      const result = await Notification.updateMany(
        { recipientPhone, isRead: false },
        { isRead: true }
      );
      return result;
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
      throw error;
    }
  }

  // Get unread notification count
  static async getUnreadCount(recipientPhone) {
    try {
      // Validate phone number
      if (!recipientPhone || recipientPhone === 'undefined' || recipientPhone === 'null') {
        console.warn('Invalid phone number provided for unread count:', recipientPhone);
        return 0;
      }
      
      const count = await Notification.countDocuments({
        recipientPhone,
        isRead: false,
      });
      return count;
    } catch (error) {
      console.error('Error getting unread count:', error);
      return 0;
    }
  }

  // Send push notification to user
  static async sendPushNotificationToUser(recipientPhone, recipientType, notificationType, title, message, metadata = {}) {
    try {
      let user;
      let pushToken;

      // Get user and push token based on type
      if (recipientType === 'patient') {
        user = await Patient.findOne({ phoneNumber: recipientPhone });
        pushToken = user?.pushToken;
      } else if (recipientType === 'physiotherapist') {
        user = await Physiotherapist.findOne({ phoneNumber: recipientPhone });
        pushToken = user?.pushToken;
      } else if (recipientType === 'doctor') {
        const Doctor = require('../models/Doctor');
        user = await Doctor.findOne({ phoneNumber: recipientPhone });
        pushToken = user?.pushToken;
      }

      if (!pushToken) {
        console.log(`No push token found for ${recipientType}: ${recipientPhone}`);
        return { success: false, reason: 'No push token' };
      }

      // Check if user has push notifications enabled
      if (user?.notificationPreferences?.push === false) {
        console.log(`Push notifications disabled for ${recipientType}: ${recipientPhone}`);
        return { success: false, reason: 'Push notifications disabled' };
      }

      // Send appropriate push notification based on type
      let result;
      if (notificationType.includes('appointment')) {
        result = await pushNotificationService.sendAppointmentNotification(
          recipientPhone,
          recipientType,
          pushToken,
          notificationType,
          metadata
        );
      } else if (notificationType.includes('payment')) {
        result = await pushNotificationService.sendPaymentNotification(
          pushToken,
          notificationType,
          metadata
        );
      } else if (notificationType.includes('chat')) {
        result = await pushNotificationService.sendChatNotification(
          pushToken,
          metadata.senderName || 'Someone',
          message
        );
      } else {
        // General notification
        result = await pushNotificationService.sendPushNotification(
          pushToken,
          title,
          message,
          { screen: 'NotificationCenter', type: notificationType }
        );
      }

      console.log(`Push notification sent to ${recipientType} ${recipientPhone}:`, result.success ? 'Success' : result.error);
      return result;
    } catch (error) {
      console.error('Error sending push notification to user:', error);
      return { success: false, error: error.message };
    }
  }

  // Appointment-related notifications
  static async sendAppointmentConfirmation(booking) {
    try {
      console.log('Sending appointment confirmation for booking:', {
        id: booking?._id,
        patientPhone: booking?.patientPhone,
        physioPhone: booking?.physioPhone,
        doctorPhone: booking?.doctorPhone,
        date: booking?.date,
        time: booking?.time
      });

      // Validate that the booking object has the required fields
      if (!booking || typeof booking !== 'object') {
        console.warn('Cannot send appointment confirmation: booking is not a valid object');
        return; // Don't throw error, just return
      }

      // Get normalized booking fields
      const bookingFields = this.getBookingFields(booking);

      if (!booking.patientPhone) {
        console.warn('Cannot send patient notification: patientPhone is missing from booking object');
        console.warn('Booking object keys:', Object.keys(booking));
        // Continue with physiotherapist notification if available
      } else {
        // Notification for patient
        await this.createNotification({
          recipientPhone: booking.patientPhone,
          recipientType: 'patient',
          type: 'appointment_confirmed',
          title: 'Appointment Confirmed',
          message: `Your appointment with physiotherapist ${booking.physioName || ''} on ${bookingFields.date} at ${bookingFields.time} has been confirmed.`,
          relatedId: booking._id?.toString(),
          relatedType: 'booking',
          priority: 'medium',
          metadata: { 
            bookingId: booking._id, 
            date: bookingFields.date, 
            time: bookingFields.time, 
            physioName: booking.physioName 
          }
        });
      }

      if (!booking.physioPhone) {
        console.warn('Cannot send physiotherapist notification: physioPhone is missing from booking object');
        console.warn('Booking object keys:', Object.keys(booking));
        // Continue without physiotherapist notification
      } else {
        // Notification for physiotherapist
        await this.createNotification({
          recipientPhone: booking.physioPhone,
          recipientType: 'physiotherapist',
          type: 'appointment_confirmed',
          title: 'New Appointment Booked',
          message: `You have a new appointment with patient ${booking.patientName || 'Unknown'} scheduled for ${bookingFields.date} at ${bookingFields.time}.`,
          relatedId: booking._id?.toString(),
          relatedType: 'booking',
          priority: 'medium',
          metadata: { 
            bookingId: booking._id, 
            date: bookingFields.date, 
            time: bookingFields.time, 
            patientName: booking.patientName 
          }
        });
      }
      
      // Send notification to doctor if one is associated with this booking
      if (booking.doctorPhone) {
        await this.createNotification({
          recipientPhone: booking.doctorPhone,
          recipientType: 'doctor',
          type: 'appointment_confirmed',
          title: 'Patient Appointment Confirmed',
          message: `Your patient ${booking.patientName || 'Unknown'} has a confirmed appointment with physiotherapist ${booking.physioName || 'Unknown'} on ${bookingFields.date} at ${bookingFields.time}.`,
          relatedId: booking._id?.toString(),
          relatedType: 'booking',
          priority: 'medium',
          metadata: { 
            bookingId: booking._id, 
            date: bookingFields.date, 
            time: bookingFields.time,
            patientName: booking.patientName,
            physioName: booking.physioName
          }
        });
      }

      console.log('Appointment confirmation notifications sent successfully');
    } catch (error) {
      console.error('Error sending appointment confirmation:', error);
      throw error;
    }
  }

  static async sendAppointmentReminder(booking, hoursBeforeAppointment = 24) {
    try {
      console.log('Sending appointment reminder for booking:', {
        id: booking?._id,
        patientPhone: booking?.patientPhone,
        physioPhone: booking?.physioPhone,
        hoursBeforeAppointment
      });

      if (!booking || typeof booking !== 'object') {
        console.warn('Cannot send appointment reminder: booking is not a valid object');
        return; // Don't throw error, just return
      }

      // Helper function to convert 12-hour time format (HH:MM AM/PM) to 24-hour format
      const convertTo24Hour = (time12) => {
        if (!time12 || typeof time12 !== 'string') return '00:00';
        
        const [time, period] = time12.split(' ');
        let [hours, minutes] = time.split(':').map(Number);
        
        if (period === 'PM' && hours !== 12) hours += 12;
        if (period === 'AM' && hours === 12) hours = 0;
        
        return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
      };

      // Get normalized booking fields
      const bookingFields = this.getBookingFields(booking);

      if (!booking.patientPhone) {
        console.warn('Cannot send appointment reminder: patientPhone is missing from booking');
        // Continue with physiotherapist reminder if available
      } else {
        try {
          const time24 = convertTo24Hour(bookingFields.time);
          const appointmentDateTime = new Date(`${bookingFields.date}T${time24}:00`);
          
          if (isNaN(appointmentDateTime.getTime())) {
            console.warn('Invalid appointment date/time for patient reminder:', { date: bookingFields.date, time: bookingFields.time });
          } else {
            const reminderTime = new Date(appointmentDateTime.getTime() - (hoursBeforeAppointment * 60 * 60 * 1000));

            // Reminder for patient
            await this.createNotification({
              recipientPhone: booking.patientPhone,
              recipientType: 'patient',
              type: 'appointment_reminder',
              title: 'Appointment Reminder',
              message: `Reminder: You have an appointment scheduled for ${bookingFields.date} at ${bookingFields.time}.`,
              relatedId: booking._id?.toString(),
              relatedType: 'booking',
              priority: 'high',
              scheduledFor: reminderTime,
              metadata: { bookingId: booking._id, date: bookingFields.date, time: bookingFields.time, hoursBeforeAppointment }
            });
          }
        } catch (error) {
          console.warn('Error creating patient appointment reminder:', error.message);
        }
      }

      if (!booking.physioPhone) {
        console.warn('Cannot send appointment reminder: physioPhone is missing from booking');
        // Continue without physiotherapist reminder
      } else {
        try {
          const time24 = convertTo24Hour(bookingFields.time);
          const appointmentDateTime = new Date(`${bookingFields.date}T${time24}:00`);
          
          if (isNaN(appointmentDateTime.getTime())) {
            console.warn('Invalid appointment date/time for physio reminder:', { date: bookingFields.date, time: bookingFields.time });
          } else {
            const reminderTime = new Date(appointmentDateTime.getTime() - (hoursBeforeAppointment * 60 * 60 * 1000));

            // Reminder for physiotherapist
            await this.createNotification({
              recipientPhone: booking.physioPhone,
              recipientType: 'physiotherapist',
              type: 'appointment_reminder',
              title: 'Appointment Reminder',
              message: `Reminder: You have an appointment scheduled for ${bookingFields.date} at ${bookingFields.time}.`,
              relatedId: booking._id?.toString(),
              relatedType: 'booking',
              priority: 'high',
              scheduledFor: reminderTime,
              metadata: { bookingId: booking._id, date: bookingFields.date, time: bookingFields.time, hoursBeforeAppointment }
            });
          }
        } catch (error) {
          console.warn('Error creating physio appointment reminder:', error.message);
        }
      }

      console.log('Appointment reminder notifications sent successfully');
    } catch (error) {
      console.error('Error sending appointment reminder:', error);
      // Don't throw error for reminders, just log it
    }
  }

  // Payment-related notifications
  static async sendPaymentConfirmation(booking) {
    try {
      console.log('Sending payment confirmation for booking:', booking._id);

      if (!booking.patientPhone) {
        console.error('Cannot send payment confirmation: patientPhone is missing');
        return;
      }

      // Get normalized booking fields
      const bookingFields = this.getBookingFields(booking);

      await this.createNotification({
        recipientPhone: booking.patientPhone,
        recipientType: 'patient',
        type: 'payment_received',
        title: 'Payment Confirmed',
        message: `Your payment of ₹${bookingFields.amount} has been successfully processed.`,
        relatedId: booking._id.toString(),
        relatedType: 'payment',
        priority: 'medium',
        metadata: { amount: bookingFields.amount, paymentId: booking.paymentId }
      });

      if (!booking.physioPhone) {
        console.error('Cannot send physiotherapist payment notification: physioPhone is missing');
      } else {
        await this.createNotification({
          recipientPhone: booking.physioPhone,
          recipientType: 'physiotherapist',
          type: 'payment_received',
          title: 'Payment Received',
          message: `Payment of ₹${bookingFields.amount} received for appointment on ${bookingFields.date}.`,
          relatedId: booking._id.toString(),
          relatedType: 'payment',
          priority: 'medium',
          metadata: { amount: bookingFields.amount, paymentId: booking.paymentId }
        });
      }

      console.log('Payment confirmation notifications sent successfully');
    } catch (error) {
      console.error('Error sending payment confirmation:', error);
    }
  }

  static async sendPaymentReminder(booking) {
    try {
      console.log('Sending payment reminder for booking:', booking._id);

      if (!booking.patientPhone) {
        console.error('Cannot send payment reminder: patientPhone is missing');
        return;
      }

      if (booking.paymentStatus === 'pending' && booking.paymentMethod === 'cash') {
        // Get normalized booking fields
        const bookingFields = this.getBookingFields(booking);
        
        await this.createNotification({
          recipientPhone: booking.patientPhone,
          recipientType: 'patient',
          type: 'payment_reminder',
          title: 'Payment Pending',
          message: `Please ensure you have ₹${bookingFields.amount} cash ready for your appointment on ${bookingFields.date}.`,
          relatedId: booking._id.toString(),
          relatedType: 'payment',
          priority: 'medium',
          metadata: { amount: bookingFields.amount, date: bookingFields.date }
        });

        console.log('Payment reminder sent successfully');
      }
    } catch (error) {
      console.error('Error sending payment reminder:', error);
    }
  }

  // Chat notifications
  static async sendChatNotification(senderPhone, recipientPhone, message, chatId) {
    try {
      await this.createNotification({
        recipientPhone,
        recipientType: 'patient', // This should be determined based on user type
        type: 'chat_message',
        title: 'New Message',
        message: message.length > 50 ? message.substring(0, 47) + '...' : message,
        relatedId: chatId,
        relatedType: 'chat',
        priority: 'medium',
        metadata: { senderPhone, fullMessage: message }
      });
    } catch (error) {
      console.error('Error sending chat notification:', error);
    }
  }

  // Process scheduled notifications
  static async processScheduledNotifications() {
    try {
      const now = new Date();
      const scheduledNotifications = await Notification.find({
        scheduledFor: { $lte: now },
        sent: false,
      });

      for (const notification of scheduledNotifications) {
        // Mark as sent
        notification.sent = true;
        notification.sentAt = now;
        await notification.save();

        console.log(`Processed scheduled notification: ${notification.title} for ${notification.recipientPhone}`);
      }

      return scheduledNotifications.length;
    } catch (error) {
      console.error('Error processing scheduled notifications:', error);
      return 0;
    }
  }

  // Delete old notifications (cleanup)
  static async cleanupOldNotifications(daysOld = 30) {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysOld);

      const result = await Notification.deleteMany({
        createdAt: { $lt: cutoffDate },
        isRead: true,
      });

      console.log(`Cleaned up ${result.deletedCount} old notifications`);
      return result.deletedCount;
    } catch (error) {
      console.error('Error cleaning up notifications:', error);
      return 0;
    }
  }
}

module.exports = NotificationService;
