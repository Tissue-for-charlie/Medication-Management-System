const { ApiError } = require('../lib/api-error');

function validate({ body, query, params }) {
    return (req, res, next) => {
        try {
            if (body) {
                const r = body.validate(req.body, { abortEarly: false, stripUnknown: true });
                if (r.error) {
                    const msgs = r.error.details.map(d => d.message);
                    // 使用首条详情作为主消息（通常是中文友好提示），其余作为 details
                    throw new ApiError(400, msgs[0], msgs);
                }
                req.body = r.value;
            }
            if (query) {
                const r = query.validate(req.query, { abortEarly: false, stripUnknown: true });
                if (r.error) {
                    const msgs = r.error.details.map(d => d.message);
                    throw new ApiError(400, msgs[0], msgs);
                }
                req.query = r.value;
            }
            if (params) {
                const r = params.validate(req.params, { abortEarly: false, stripUnknown: true });
                if (r.error) {
                    const msgs = r.error.details.map(d => d.message);
                    throw new ApiError(400, msgs[0], msgs);
                }
                req.params = r.value;
            }
            next();
        } catch (e) {
            next(e);
        }
    };
}

module.exports = { validate };
