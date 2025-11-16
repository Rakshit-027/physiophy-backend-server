const mongoose = require('mongoose');

const MessageSchema = new mongoose.Schema({
  sender: { type: String, required: true }, // phoneNumber
  senderName: { type: String },
  senderRole: { type: String, enum: ['patient', 'physiotherapist'] }, // User role
  receiver: { type: String, required: true }, // phoneNumber
  receiverName: { type: String },
  message: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
  isRead: { type: Boolean, default: false }, // Read receipt
  readAt: { type: Date }, // When message was read
  attachmentUrl: { type: String }, // Optional file attachment URL
  attachmentType: { type: String }, // image, document, etc.
  isDeleted: { type: Boolean, default: false }, // Soft delete
}, { timestamps: true });

// Index for faster queries
MessageSchema.index({ sender: 1, receiver: 1, timestamp: -1 });
MessageSchema.index({ receiver: 1, isRead: 1 }); // For unread count

module.exports = mongoose.model('Message', MessageSchema);
