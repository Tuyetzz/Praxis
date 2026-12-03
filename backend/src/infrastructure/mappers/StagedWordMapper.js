// src/infrastructure/mappers/StagedWordMapper.js
const BaseMapper = require("./BaseMapper");
const StagedWordEntity = require("../../domain/entities/StagedWord");

class StagedWordMapper extends BaseMapper {
  constructor() {
    super(StagedWordEntity);
  }
}

module.exports = new StagedWordMapper();   // export an instance, not the class
