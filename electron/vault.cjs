// Guarda um dado criptografado pelo Windows (safeStorage). Sem criptografia disponível, fica só na memória.
const fs = require('node:fs');

function createVault(file, safeStorage) {
  let memory = null;
  return {
    read() {
      if (memory) return memory;
      try { memory = JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); } catch { memory = null; }
      return memory;
    },
    write(value) {
      memory = value;
      if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(value)));
    },
    clear() {
      memory = null;
      try { fs.unlinkSync(file); } catch { /* já não existe */ }
    },
  };
}

module.exports = { createVault };
