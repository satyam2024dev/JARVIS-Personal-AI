import { Router } from 'express';
import {
  createTask,
  deleteTask,
  getTaskById,
  getTasks,
  updateTask,
} from '../controllers/taskController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = Router();

const taskMutationLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many task requests. Please slow down.',
});

router.use(protect);

router.get('/', getTasks);
router.post('/', taskMutationLimiter, createTask);
router.get('/:id', getTaskById);
router.patch('/:id', taskMutationLimiter, updateTask);
router.delete('/:id', taskMutationLimiter, deleteTask);

export default router;
