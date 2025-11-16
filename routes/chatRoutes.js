const express = require('express');
const router = express.Router();
const Message = require('../models/Message');
const { protect } = require('../middleware/authMiddleware');

// Optional auth middleware for chat endpoints
const optionalAuth = (req, res, next) => {
  let token;
  
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      token = req.headers.authorization.split(' ')[1];
      const jwt = require('jsonwebtoken');
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = decoded;
      console.log('✅ Chat auth: Token verified');
    } catch (err) {
      console.log('⚠️ Chat auth: Token invalid, proceeding without auth');
      // Continue without auth
    }
  } else {
    console.log('⚠️ Chat auth: No token provided, proceeding without auth');
  }
  
  next();
};

// Send a message
router.post('/send', optionalAuth, async (req, res) => {
  const { sender, senderName, senderRole, receiver, receiverName, message, attachmentUrl, attachmentType } = req.body;
  
  if (!sender || !receiver || !message.trim()) {
    return res.status(400).json({ success: false, error: 'Missing required fields' });
  }

  try {
    const msg = await Message.create({
      sender,
      senderName,
      senderRole,
      receiver,
      receiverName,
      message: message.trim(),
      attachmentUrl,
      attachmentType,
      isRead: false,
    });

    // Populate sender name if not provided
    if (!msg.senderName) {
      msg.senderName = 'User';
    }

    res.json({ success: true, message: msg });
  } catch (error) {
    console.error('Error sending message:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get chat history between two users with pagination
router.get('/history', optionalAuth, async (req, res) => {
  const { user1, user2, page = 1, limit = 50 } = req.query;

  if (!user1 || !user2) {
    return res.status(400).json({ success: false, error: 'Missing required fields' });
  }

  try {
    const skip = (page - 1) * limit;
    
    const messages = await Message.find({
      isDeleted: false,
      $or: [
        { sender: user1, receiver: user2 },
        { sender: user2, receiver: user1 }
      ]
    })
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Message.countDocuments({
      isDeleted: false,
      $or: [
        { sender: user1, receiver: user2 },
        { sender: user2, receiver: user1 }
      ]
    });

    // Mark messages as read for user1
    await Message.updateMany(
      {
        receiver: user1,
        sender: user2,
        isRead: false,
        isDeleted: false
      },
      {
        isRead: true,
        readAt: new Date()
      }
    );

    res.json({
      success: true,
      messages: messages.reverse(), // Reverse to get chronological order
      pagination: {
        total,
        pages: Math.ceil(total / limit),
        currentPage: page,
        limit
      }
    });
  } catch (error) {
    console.error('Error fetching messages:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get unread message count for a user
router.get('/unread/:phoneNumber', optionalAuth, async (req, res) => {
  const { phoneNumber } = req.params;

  if (!phoneNumber) {
    return res.status(400).json({ success: false, error: 'Phone number required' });
  }

  try {
    const unreadCount = await Message.countDocuments({
      receiver: phoneNumber,
      isRead: false,
      isDeleted: false
    });

    res.json({ success: true, unreadCount });
  } catch (error) {
    console.error('Error fetching unread count:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get list of all conversations for a user
router.get('/conversations/:phoneNumber', optionalAuth, async (req, res) => {
  const { phoneNumber } = req.params;

  if (!phoneNumber) {
    return res.status(400).json({ success: false, error: 'Phone number required' });
  }

  try {
    // Get all unique conversations
    const conversations = await Message.aggregate([
      {
        $match: {
          $or: [{ sender: phoneNumber }, { receiver: phoneNumber }],
          isDeleted: false
        }
      },
      {
        $group: {
          _id: {
            $cond: [
              { $eq: ['$sender', phoneNumber] },
              '$receiver',
              '$sender'
            ]
          },
          otherUserName: {
            $first: {
              $cond: [
                { $eq: ['$sender', phoneNumber] },
                '$receiverName',
                '$senderName'
              ]
            }
          },
          lastMessage: { $last: '$message' },
          lastMessageTime: { $last: '$timestamp' },
          unreadCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$receiver', phoneNumber] },
                    { $eq: ['$isRead', false] }
                  ]
                },
                1,
                0
              ]
            }
          }
        }
      },
      {
        $sort: { lastMessageTime: -1 }
      }
    ]);

    res.json({ success: true, conversations });
  } catch (error) {
    console.error('Error fetching conversations:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Mark message as read
router.put('/mark-read/:messageId', optionalAuth, async (req, res) => {
  const { messageId } = req.params;

  try {
    const message = await Message.findByIdAndUpdate(
      messageId,
      { isRead: true, readAt: new Date() },
      { new: true }
    );

    res.json({ success: true, message });
  } catch (error) {
    console.error('Error marking message as read:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Delete a message (soft delete)
router.delete('/:messageId', optionalAuth, async (req, res) => {
  const { messageId } = req.params;

  try {
    const message = await Message.findByIdAndUpdate(
      messageId,
      { isDeleted: true },
      { new: true }
    );

    res.json({ success: true, message });
  } catch (error) {
    console.error('Error deleting message:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Search messages
router.get('/search/:phoneNumber', optionalAuth, async (req, res) => {
  const { phoneNumber } = req.params;
  const { query, otherUser } = req.query;

  if (!phoneNumber || !query) {
    return res.status(400).json({ success: false, error: 'Phone number and query required' });
  }

  try {
    const searchMessages = await Message.find({
      isDeleted: false,
      $or: [
        { sender: phoneNumber },
        { receiver: phoneNumber }
      ],
      message: { $regex: query, $options: 'i' },
      ...(otherUser && {
        $or: [
          { sender: otherUser, receiver: phoneNumber },
          { sender: phoneNumber, receiver: otherUser }
        ]
      })
    }).sort({ timestamp: -1 });

    res.json({ success: true, messages: searchMessages });
  } catch (error) {
    console.error('Error searching messages:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
