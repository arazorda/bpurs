module Data.Ord where

import Data.Eq (class Eq)
import Data.Ordering (Ordering(..))

class Eq a <= Ord a where
  compare :: a -> a -> Ordering

foreign import ordIntImpl :: Ordering -> Ordering -> Ordering -> Int -> Int -> Ordering

instance Ord Int where
  compare = ordIntImpl LT EQ GT
