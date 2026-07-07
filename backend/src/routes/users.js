const express = require('express');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/async-handler');
const { idParam } = require('../schemas/common');
const { usersListQuery, userCreateBody, userUpdateBody, roleChangeBody } = require('../schemas/users');
const { listUsers, getUser, createUser, updateUser, deleteUser, changeUserRole } = require('../controllers/users');

const router = express.Router();

router.get('/', validate({ query: usersListQuery }), asyncHandler(listUsers));
router.post('/', validate({ body: userCreateBody }), asyncHandler(createUser));
router.get('/:id', validate({ params: idParam }), asyncHandler(getUser));
router.put('/:id', validate({ params: idParam, body: userUpdateBody }), asyncHandler(updateUser));
// 角色变更专用接口（路由层已挂 authenticate('超级管理员')）
router.put('/:id/role', validate({ params: idParam, body: roleChangeBody }), asyncHandler(changeUserRole));
router.delete('/:id', validate({ params: idParam }), asyncHandler(deleteUser));

module.exports = { router };
