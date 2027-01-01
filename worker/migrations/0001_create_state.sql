-- One row only. AES-GCM plaintext and the decryption key never reach D1.
CREATE TABLE IF NOT EXISTS planner_state (
    slot INTEGER PRIMARY KEY CHECK(slot=1),
    revision INTEGER NOT NULL CHECK(revision>=1 AND revision<=9007199254740991),
    v INTEGER NOT NULL CHECK(v=1),
    iv TEXT NOT NULL CHECK(length(iv)=16),
    data TEXT NOT NULL CHECK(length(data)>=22 AND length(data)<=1500000)
) STRICT;
