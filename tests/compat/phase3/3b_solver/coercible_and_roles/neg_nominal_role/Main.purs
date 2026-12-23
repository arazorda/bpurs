module Main where

import Safe.Coerce (coerce)

newtype Age = Age Int

data NomBox a = NomBox a
type role NomBox nominal

bad :: NomBox Age -> NomBox Int
bad = coerce
