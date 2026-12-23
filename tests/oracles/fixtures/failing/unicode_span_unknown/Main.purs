module Main where

keep :: forall a b. a -> b -> b
keep _ y = y

probe :: Int
probe = keep "😀😀😀éλ" missingIdent
