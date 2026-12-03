// src/interfaces/controllers/AIController.js
const aiErrorStatus = require("./aiErrorStatus");

class AIController {
  constructor({ generateQuiz }) {
    this.generateQuiz = generateQuiz;
  }

  async generateQuizQuestions(req, res) {
    try {
      const result = await this.generateQuiz.execute(req.body || {});
      return res.status(200).json(result);
    } catch (error) {
      return res.status(aiErrorStatus(error)).json({ message: error.message });
    }
  }
}

module.exports = AIController;
