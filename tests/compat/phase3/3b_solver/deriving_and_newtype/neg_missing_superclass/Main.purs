module Main where

import Data.Ord (class Ord)

newtype BadSuper = BadSuper Int

-- Missing Eq BadSuper superclass instance triggers MissingNewtypeSuperclassInstance warning
derive newtype instance Ord BadSuper
