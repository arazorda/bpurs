module Main where

-- Intentionally NO Main.js file!
-- `--codegen js` MUST fail with MissingFFIModule (rc=1)
-- `--codegen corefn,docs` MUST succeed (rc=0) and emit corefn.json + docs.json!
foreign import missingForeignVal :: Int

useIt :: Int
useIt = missingForeignVal
