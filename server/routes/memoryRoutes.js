import express from 'express';
import {
  clearAllMemories,
  createMemory,
  deleteMemory,
  getMemories,
  getMemoryById,
  searchMemories,
  updateMemory,
} from '../controllers/memoryController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

const memoryRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many memory requests. Please slow down briefly.',
});

router.use(protect, memoryRateLimiter);

// Note: `/search` MUST be defined before `/:id` so Express doesn't treat "search" as an :id
router.get('/search', searchMemories);
router.get('/', getMemories);
router.post('/', createMemory);
router.delete('/', clearAllMemories);
router.get('/:id', getMemoryById);
router.put('/:id', updateMemory);
router.delete('/:id', deleteMemory);

export default router;
