module Main where

-- U+16ED4 is unassigned (Cn) in Unicode 17.0.0 and must be rejected by the lexer
bad_𖻔 :: Int
bad_𖻔 = 1
