import { Router } from 'express';
import {
  searchUsers,
  getSuggestedUsers,
  getUserProfile,
  toggleFollow,
  getPendingRequests,
  acceptFollowRequest,
  rejectFollowRequest,
  getFollowers,
  getFollowing,
} from '../controllers/userController.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

router.use(authenticate);

router.get('/search', searchUsers);
router.get('/suggested', getSuggestedUsers);
router.get('/requests/pending', getPendingRequests);
router.post('/requests/:id/accept', acceptFollowRequest);
router.post('/requests/:id/reject', rejectFollowRequest);
router.get('/:username', getUserProfile);
router.post('/:id/follow', toggleFollow);
router.get('/:id/followers', getFollowers);
router.get('/:id/following', getFollowing);

export default router;
