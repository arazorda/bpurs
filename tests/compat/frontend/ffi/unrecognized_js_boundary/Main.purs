module Main where

-- Main.js uses ES2022 private class fields and nullish coalescing (`??`),
-- which fall outside stock `language-javascript`'s parser grammar.
-- Stock purs 0.15.17 treats unrecognized JS syntax as Unrecognized (skips export validation, rc=0).
foreign import modernVal :: Int
foreign import notCheckedWhenUnrecognized :: Int
