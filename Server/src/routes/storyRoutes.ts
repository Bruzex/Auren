import { Router } from 'express';
import {
  createStory,
  getStoriesFeed,
  getUserStories,
  viewStory,
  likeStory,
  getStoryLikes,
  deleteStory,
} from '../controllers/storyController.js';
import { authenticate } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = Router();

router.use(authenticate);

router.post('/', upload.single('media'), createStory);
router.get('/feed', getStoriesFeed);
router.get('/user/:userId', getUserStories);
router.post('/:id/view', viewStory);
router.post('/:id/like', likeStory);
router.get('/:id/likes', getStoryLikes);
router.delete('/:id', deleteStory);

export default router;
