import { Router } from 'express';
import {
  deleteConversation,
  getConversationById,
  getConversations,
  renameConversation,
  sendMessage,
} from '../controllers/chatController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = Router();

const chatMessageLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many chat requests. Please wait a moment before sending more messages.',
});

router.use(protect);

router.post('/message', chatMessageLimiter, sendMessage);
router.get('/conversations', getConversations);
router.get('/conversations/:id', getConversationById);
router.patch('/conversations/:id', renameConversation);
router.delete('/conversations/:id', deleteConversation);

export default router;
