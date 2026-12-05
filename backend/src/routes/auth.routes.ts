import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireAllowedOrigin } from '../middleware/origin.middleware.js';
import { validateBody } from '../middleware/validate.js';
import { loginSchema, registerSchema } from '../validators/auth.validators.js';

export const authRouter = Router();

authRouter.post('/register', validateBody(registerSchema), AuthController.register);
authRouter.post('/login', validateBody(loginSchema), AuthController.login);
authRouter.post('/refresh', requireAllowedOrigin, AuthController.refresh);
authRouter.post('/logout', requireAllowedOrigin, AuthController.logout);
authRouter.post('/logout-all', authenticate, AuthController.logoutAll);