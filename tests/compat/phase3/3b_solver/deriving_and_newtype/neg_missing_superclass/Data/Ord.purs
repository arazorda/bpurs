module Data.Ord where

import Data.Eq (class Eq)
import Data.Ordering (Ordering(..))

class Eq a <= Ord a where
  compare :: a -> a -> Ordering

instance Ord Int where
  compare _ _ = EQ
