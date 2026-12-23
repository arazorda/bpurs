module A where

import B

-- Deliberate body parse error: `purs graph` parses header only and returns rc=0!
brokenBody = @@@ %%% (unclosed
