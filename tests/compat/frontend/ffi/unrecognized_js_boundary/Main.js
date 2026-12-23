class SecretBox {
  #v = 42;
  read() {
    return this.#v ?? 0;
  }
}

export const modernVal = new SecretBox().read();
