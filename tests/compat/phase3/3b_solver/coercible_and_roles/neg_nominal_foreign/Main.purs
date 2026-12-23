module Main where

import Safe.Coerce (coerce)

newtype Age = Age Int

-- Foreign data defaults to nominal role
foreign import data ForeignBox :: Type -> Type

bad :: ForeignBox Age -> ForeignBox Int
bad = coerce
